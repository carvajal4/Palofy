from datetime import datetime, date
from sqlalchemy import Column, String, Integer, Float, Boolean, Text, ForeignKey, DateTime, Date
from sqlalchemy.orm import relationship
from database import Base


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    spotify_id = Column(String, unique=True, index=True, nullable=False)
    display_name = Column(String)
    avatar_url = Column(Text, nullable=True)
    refresh_token = Column(Text, nullable=False)

    ratings = relationship("Rating", back_populates="user")


class Artist(Base):
    __tablename__ = "artists"

    id = Column(String, primary_key=True)
    name = Column(String, nullable=False)
    image_url = Column(Text, nullable=True)

    albums = relationship("Album", back_populates="artist")


class Album(Base):
    __tablename__ = "albums"

    id = Column(String, primary_key=True)
    title = Column(String, nullable=False)
    artist_id = Column(String, ForeignKey("artists.id"), nullable=False)
    cover_url = Column(Text)
    release_year = Column(Integer)
    total_tracks = Column(Integer)

    artist = relationship("Artist", back_populates="albums")
    ratings = relationship("Rating", back_populates="album")


class Rating(Base):
    __tablename__ = "ratings"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    album_id = Column(String, ForeignKey("albums.id"), nullable=False)

    score = Column(Float, nullable=True)                   # Nota actual (1.0 a 10.0)
    previous_score = Column(Float, nullable=True)          # Nota anterior (si se recalificó)
    review = Column(Text, nullable=True)                   # Microreseña opcional

    listened_date = Column(Date, nullable=True)            # Fecha de escucha actual
    previous_listened_date = Column(Date, nullable=True)   # Fecha de escucha anterior
    listened_before = Column(Boolean, default=False)       # True = ya escuchado antes
    auto_detected = Column(Boolean, default=True)          # True = Sync; False = Manual
    
    ignored = Column(Boolean, default=False)                 # <-- NUEVA COLUMNA
    pending_relisten_prompt = Column(Boolean, default=False) # <-- NUEVA COLUMNA

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    user = relationship("User", back_populates="ratings")
    album = relationship("Album", back_populates="ratings")