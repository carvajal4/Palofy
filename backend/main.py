import os
import urllib.parse
import base64
from collections import defaultdict
from datetime import date

import httpx
from fastapi import FastAPI, HTTPException, Depends, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from sqlalchemy import func
from dotenv import load_dotenv

import models
from database import engine, get_db

# ==============================================================================
# 1. CONFIGURACIÓN INICIAL Y BASE DE DATOS
# ==============================================================================
load_dotenv()

models.Base.metadata.create_all(bind=engine)

app = FastAPI(title="Palofy API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

CLIENT_ID = os.getenv("SPOTIFY_CLIENT_ID")
CLIENT_SECRET = os.getenv("SPOTIFY_CLIENT_SECRET")
REDIRECT_URI = os.getenv("SPOTIFY_REDIRECT_URI")
FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:5173")
SCOPES = "user-read-recently-played user-read-private user-read-email"


# ==============================================================================
# 2. ESQUEMAS DE VALIDACIÓN (PYDANTIC)
# ==============================================================================
class ManualAlbumCreate(BaseModel):
    spotify_album_id: str
    wants_to_rate: bool = False
    score: float | None = Field(None, ge=1.0, le=10.0)
    review: str | None = Field(None, max_length=300)
    listened_date: date | None = None
    listened_before: bool = False


class RatingUpdate(BaseModel):
    score: float | None = Field(None, ge=1.0, le=10.0)
    review: str | None = Field(None, max_length=300)
    listened_date: date | None = None
    listened_before: bool | None = None
    ignored: bool | None = None
    dismiss_relisten_prompt: bool = False


# ==============================================================================
# 3. FUNCIONES AUXILIARES
# ==============================================================================
def get_basic_auth_header() -> dict:
    credenciales = f"{CLIENT_ID}:{CLIENT_SECRET}"
    b64 = base64.b64encode(credenciales.encode()).decode()
    return {
        "Authorization": f"Basic {b64}",
        "Content-Type": "application/x-www-form-urlencoded",
    }


async def renovar_access_token(refresh_token: str) -> str:
    data = {
        "grant_type": "refresh_token",
        "refresh_token": refresh_token,
    }
    async with httpx.AsyncClient() as client:
        res = await client.post(
            "https://accounts.spotify.com/api/token",
            headers=get_basic_auth_header(),
            data=data,
        )
        if res.status_code != 200:
            raise HTTPException(
                status_code=401, detail="No se pudo renovar el token de Spotify"
            )
        return res.json()["access_token"]


def es_escucha_valida_de_album(secuencia_pistas: list[int], total_tracks: int) -> bool:
    """
    Verifica si el usuario realmente escuchó el álbum y no solo pistas sueltas:
    - Criterio 1: Al menos 3 canciones escuchadas en orden secuencial (ej. 1->2->3).
    - Criterio 2: Al menos el 50% de las canciones del álbum (mínimo 3 pistas).
    """
    pistas_unicas = set(secuencia_pistas)
    if len(pistas_unicas) < 3:
        return False

    # Criterio 2: Porcentaje completado
    if total_tracks and len(pistas_unicas) >= max(3, total_tracks * 0.5):
        return True

    # Criterio 1: Racha consecutiva en orden cronológico
    racha = 1
    for i in range(1, len(secuencia_pistas)):
        if secuencia_pistas[i] == secuencia_pistas[i - 1] + 1:
            racha += 1
            if racha >= 3:
                return True
        elif secuencia_pistas[i] != secuencia_pistas[i - 1]:
            racha = 1

    return False


async def obtener_o_crear_album_y_artista(
    album_info: dict,
    access_token: str,
    client: httpx.AsyncClient,
    db: Session,
) -> models.Album:
    artista_data = album_info["artists"][0]
    artista = (
        db.query(models.Artist)
        .filter(models.Artist.id == artista_data["id"])
        .first()
    )

    if not artista:
        art_res = await client.get(
            f"https://api.spotify.com/v1/artists/{artista_data['id']}",
            headers={"Authorization": f"Bearer {access_token}"},
        )
        foto_artista = None
        if art_res.status_code == 200:
            imagenes = art_res.json().get("images", [])
            if imagenes:
                foto_artista = imagenes[0]["url"]

        artista = models.Artist(
            id=artista_data["id"],
            name=artista_data["name"],
            image_url=foto_artista,
        )
        db.add(artista)
        db.flush()

    album_db = db.query(models.Album).filter(models.Album.id == album_info["id"]).first()
    if not album_db:
        anio = (
            int(album_info["release_date"][:4])
            if album_info.get("release_date")
            else None
        )
        portada = album_info["images"][0]["url"] if album_info.get("images") else None

        album_db = models.Album(
            id=album_info["id"],
            title=album_info["name"],
            artist_id=artista.id,
            cover_url=portada,
            release_year=anio,
            total_tracks=album_info.get("total_tracks"),
        )
        db.add(album_db)
        db.flush()

    return album_db


# ==============================================================================
# 4. AUTENTICACIÓN OAUTH 2.0
# ==============================================================================
@app.get("/auth/login")
def login():
    params = {
        "client_id": CLIENT_ID,
        "response_type": "code",
        "redirect_uri": REDIRECT_URI,
        "scope": SCOPES,
    }
    url = f"https://accounts.spotify.com/authorize?{urllib.parse.urlencode(params)}"
    return RedirectResponse(url)


@app.get("/auth/callback")
async def callback(
    code: str | None = None,
    error: str | None = None,
    db: Session = Depends(get_db),
):
    if error or not code:
        raise HTTPException(status_code=400, detail=f"Error de autorización: {error}")

    data = {
        "grant_type": "authorization_code",
        "code": code,
        "redirect_uri": REDIRECT_URI,
    }

    async with httpx.AsyncClient() as client:
        token_res = await client.post(
            "https://accounts.spotify.com/api/token",
            headers=get_basic_auth_header(),
            data=data,
        )
        if token_res.status_code != 200:
            raise HTTPException(status_code=400, detail=token_res.json())

        token_data = token_res.json()
        access_token = token_data["access_token"]
        refresh_token = token_data["refresh_token"]

        perfil_res = await client.get(
            "https://api.spotify.com/v1/me",
            headers={"Authorization": f"Bearer {access_token}"},
        )
        perfil = perfil_res.json()

    foto_perfil = perfil["images"][0]["url"] if perfil.get("images") else None

    usuario = (
        db.query(models.User)
        .filter(models.User.spotify_id == perfil["id"])
        .first()
    )

    if usuario:
        usuario.refresh_token = refresh_token
        usuario.display_name = perfil.get("display_name")
        usuario.avatar_url = foto_perfil
    else:
        usuario = models.User(
            spotify_id=perfil["id"],
            display_name=perfil.get("display_name"),
            avatar_url=foto_perfil,
            refresh_token=refresh_token,
        )
        db.add(usuario)

    db.commit()
    db.refresh(usuario)

    query_params = urllib.parse.urlencode(
        {
            "user_id": usuario.id,
            "display_name": usuario.display_name or "",
            "avatar_url": usuario.avatar_url or "",
        }
    )
    return RedirectResponse(url=f"{FRONTEND_URL}?{query_params}")


# ==============================================================================
# 5. MOTOR DE SINCRONIZACIÓN INTELIGENTE
# ==============================================================================
@app.get("/api/sync/{user_id}")
async def sincronizar_historial(user_id: int, db: Session = Depends(get_db)):
    usuario = db.query(models.User).filter(models.User.id == user_id).first()
    if not usuario:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")

    access_token = await renovar_access_token(usuario.refresh_token)

    async with httpx.AsyncClient() as client:
        res = await client.get(
            "https://api.spotify.com/v1/me/player/recently-played?limit=50",
            headers={"Authorization": f"Bearer {access_token}"},
        )
        if res.status_code != 200:
            raise HTTPException(status_code=400, detail="Error al leer historial de Spotify")

        # Invertimos la lista para analizar en orden cronológico real (del más antiguo al más reciente)
        items = list(reversed(res.json().get("items", [])))

        historial_albumes = defaultdict(lambda: {"track_numbers": [], "info": None})

        for item in items:
            track = item["track"]
            album = track["album"]
            if album["album_type"] != "album":
                continue

            album_id = album["id"]
            historial_albumes[album_id]["track_numbers"].append(track.get("track_number", 0))
            historial_albumes[album_id]["info"] = album

        nuevos_detectados = []
        reescuchas_detectadas = []

        for album_id, datos in historial_albumes.items():
            total_tracks = datos["info"].get("total_tracks", 0)
            if not es_escucha_valida_de_album(datos["track_numbers"], total_tracks):
                continue

            album_db = await obtener_o_crear_album_y_artista(
                datos["info"], access_token, client, db
            )

            rating_existente = (
                db.query(models.Rating)
                .filter(
                    models.Rating.user_id == usuario.id,
                    models.Rating.album_id == album_id,
                )
                .first()
            )

            if not rating_existente:
                nuevo_rating = models.Rating(
                    user_id=usuario.id,
                    album_id=album_id,
                    score=None,
                    listened_date=date.today(),
                    listened_before=False,
                    auto_detected=True,
                )
                db.add(nuevo_rating)
                nuevos_detectados.append(album_db.title)
            elif (
                not rating_existente.ignored
                and rating_existente.score is not None
                and rating_existente.listened_date != date.today()
            ):
                rating_existente.listened_before = True
                rating_existente.pending_relisten_prompt = True
                reescuchas_detectadas.append(album_db.title)

    db.commit()

    return {
        "estado": "Sincronización completada",
        "albumes_nuevos_detectados": nuevos_detectados,
        "reescuchas_para_consultar": reescuchas_detectadas,
    }


# ==============================================================================
# 6. BUSCADOR MANUAL Y GESTIÓN DE CALIFICACIONES
# ==============================================================================
@app.get("/api/spotify/search/{user_id}")
async def buscar_albumes_spotify(
    user_id: int,
    q: str = Query(..., min_length=1),
    db: Session = Depends(get_db),
):
    usuario = db.query(models.User).filter(models.User.id == user_id).first()
    if not usuario:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")

    access_token = await renovar_access_token(usuario.refresh_token)
    params = {"q": q, "type": "album", "limit": 10}

    async with httpx.AsyncClient() as client:
        res = await client.get(
            f"https://api.spotify.com/v1/search?{urllib.parse.urlencode(params)}",
            headers={"Authorization": f"Bearer {access_token}"},
        )
        if res.status_code != 200:
            raise HTTPException(status_code=400, detail="Error en búsqueda de Spotify")

        albumes = res.json().get("albums", {}).get("items", [])

    return [
        {
            "spotify_album_id": a["id"],
            "title": a["name"],
            "artist": a["artists"][0]["name"] if a.get("artists") else "Desconocido",
            "release_year": a["release_date"][:4] if a.get("release_date") else None,
            "cover_url": a["images"][0]["url"] if a.get("images") else None,
            "total_tracks": a.get("total_tracks"),
        }
        for a in albumes
    ]


@app.post("/api/ratings/manual/{user_id}")
async def agregar_album_manual(
    user_id: int,
    payload: ManualAlbumCreate,
    db: Session = Depends(get_db),
):
    usuario = db.query(models.User).filter(models.User.id == user_id).first()
    if not usuario:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")

    if payload.wants_to_rate and payload.score is None:
        raise HTTPException(
            status_code=400,
            detail="Debes indicar una nota (1.0 a 10.0) si elegiste calificar el álbum.",
        )

    access_token = await renovar_access_token(usuario.refresh_token)

    async with httpx.AsyncClient() as client:
        res = await client.get(
            f"https://api.spotify.com/v1/albums/{payload.spotify_album_id}",
            headers={"Authorization": f"Bearer {access_token}"},
        )
        if res.status_code != 200:
            raise HTTPException(status_code=404, detail="Álbum no encontrado en Spotify")

        album_db = await obtener_o_crear_album_y_artista(
            res.json(), access_token, client, db
        )

    nota_final = round(payload.score, 1) if payload.wants_to_rate else None
    resena_final = payload.review if payload.wants_to_rate else None

    rating = (
        db.query(models.Rating)
        .filter(
            models.Rating.user_id == usuario.id,
            models.Rating.album_id == album_db.id,
        )
        .first()
    )

    if rating:
        if nota_final is not None and rating.score is not None and rating.score != nota_final:
            rating.previous_score = rating.score
            rating.previous_listened_date = rating.listened_date
            rating.listened_before = True

        if nota_final is not None:
            rating.score = nota_final
            rating.review = resena_final
        rating.listened_date = payload.listened_date or rating.listened_date
        rating.listened_before = payload.listened_before or rating.listened_before
        rating.ignored = False
        rating.pending_relisten_prompt = False
    else:
        rating = models.Rating(
            user_id=usuario.id,
            album_id=album_db.id,
            score=nota_final,
            review=resena_final,
            listened_date=payload.listened_date,
            listened_before=payload.listened_before,
            auto_detected=False,
        )
        db.add(rating)

    db.commit()
    db.refresh(rating)

    return {
        "mensaje": "Álbum registrado correctamente",
        "rating_id": rating.id,
        "album": album_db.title,
        "score": rating.score,
        "previous_score": rating.previous_score,
    }


@app.put("/api/ratings/{rating_id}")
def actualizar_rating(
    rating_id: int,
    payload: RatingUpdate,
    db: Session = Depends(get_db),
):
    rating = db.query(models.Rating).filter(models.Rating.id == rating_id).first()
    if not rating:
        raise HTTPException(status_code=404, detail="Registro no encontrado")

    if payload.ignored is not None:
        rating.ignored = payload.ignored

    if payload.dismiss_relisten_prompt:
        rating.pending_relisten_prompt = False

    if payload.score is not None:
        nueva_nota = round(payload.score, 1)
        if rating.score is not None and rating.score != nueva_nota:
            rating.previous_score = rating.score
            rating.previous_listened_date = rating.listened_date
            rating.listened_before = True

        rating.score = nueva_nota
        rating.pending_relisten_prompt = False

    if payload.review is not None:
        rating.review = payload.review

    if payload.listened_date is not None:
        rating.listened_date = payload.listened_date

    if payload.listened_before is not None:
        rating.listened_before = payload.listened_before

    db.commit()
    db.refresh(rating)

    return {
        "mensaje": "Registro actualizado",
        "rating_id": rating.id,
        "score": rating.score,
        "previous_score": rating.previous_score,
        "listened_date": rating.listened_date,
        "previous_listened_date": rating.previous_listened_date,
        "ignored": rating.ignored,
    }


# ==============================================================================
# 7. CONSULTAS, FILTROS Y ESTADÍSTICAS
# ==============================================================================
@app.get("/api/ratings/{user_id}")
def listar_albumes_usuario(
    user_id: int,
    estado: str = Query("all"),
    min_score: float | None = Query(None, ge=1.0, le=10.0),
    artist_id: str | None = None,
    db: Session = Depends(get_db),
):
    query = (
        db.query(models.Rating)
        .join(models.Album)
        .join(models.Artist)
        .filter(models.Rating.user_id == user_id, models.Rating.ignored == False)
    )

    if estado == "pending":
        query = query.filter(models.Rating.score.is_(None))
    elif estado == "rated":
        query = query.filter(models.Rating.score.isnot(None))
    elif estado == "relisten":
        query = query.filter(models.Rating.pending_relisten_prompt == True)

    if min_score is not None:
        query = query.filter(models.Rating.score >= min_score)

    if artist_id:
        query = query.filter(models.Album.artist_id == artist_id)

    registros = query.order_by(models.Rating.updated_at.desc()).all()

    return [
        {
            "rating_id": r.id,
            "album_id": r.album.id,
            "title": r.album.title,
            "cover_url": r.album.cover_url,
            "release_year": r.album.release_year,
            "artist": {
                "id": r.album.artist.id,
                "name": r.album.artist.name,
                "image_url": r.album.artist.image_url,
            },
            "score": r.score,
            "previous_score": r.previous_score,
            "review": r.review,
            "listened_date": r.listened_date,
            "previous_listened_date": r.previous_listened_date,
            "listened_before": r.listened_before,
            "pending_relisten_prompt": r.pending_relisten_prompt,
        }
        for r in registros
    ]


@app.get("/api/stats/artists/{user_id}")
def obtener_promedio_artistas(user_id: int, db: Session = Depends(get_db)):
    resultados = (
        db.query(
            models.Artist.id,
            models.Artist.name,
            models.Artist.image_url,
            func.avg(models.Rating.score).label("promedio"),
            func.count(models.Rating.score).label("albumes_calificados"),
            func.count(models.Rating.id).label("total_albumes"),
        )
        .join(models.Album, models.Artist.id == models.Album.artist_id)
        .join(models.Rating, models.Album.id == models.Rating.album_id)
        .filter(
            models.Rating.user_id == user_id,
            models.Rating.ignored == False,
        )
        .group_by(models.Artist.id)
        .order_by(func.count(models.Rating.id).desc())
        .all()
    )

    return [
        {
            "artist_id": r.id,
            "name": r.name,
            "image_url": r.image_url,
            "average_score": round(float(r.promedio), 2) if r.promedio is not None else None,
            "rated_albums_count": r.albumes_calificados,
            "total_albums_count": r.total_albumes,
        }
        for r in resultados
    ]