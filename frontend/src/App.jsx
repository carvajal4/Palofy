import { useState, useEffect, useMemo } from 'react';
import {
  RefreshCw,
  Plus,
  Search,
  RotateCcw,
  MessageSquare,
  Disc,
  Library,
  Users,
  X,
  Check,
  Trash2,
  SlidersHorizontal,
  LogOut,
} from 'lucide-react';

const API_URL = import.meta.env.VITE_API_URL || `http://${window.location.hostname}:8000`;

export default function App() {
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem('palofy_user');
    return saved ? JSON.parse(saved) : null;
  });

  const [activeTab, setActiveTab] = useState('recent');
  const [albums, setAlbums] = useState([]);
  const [artists, setArtists] = useState([]);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState(null);

  // Modals
  const [selectedRating, setSelectedRating] = useState(null);
  const [isSearchOpen, setIsSearchOpen] = useState(false);

  // Filters for "All Albums"
  const [showAlbumFilters, setShowAlbumFilters] = useState(true);
  const [albumSearch, setAlbumSearch] = useState('');
  const [selectedArtistFilter, setSelectedArtistFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [minAlbumScore, setMinAlbumScore] = useState('');
  const [listenedDateFilter, setListenedDateFilter] = useState('');
  const [albumSort, setAlbumSort] = useState('recent');

  // Filters for "Artists"
  const [artistSearch, setArtistSearch] = useState('');
  const [minArtistScore, setMinArtistScore] = useState('');
  const [artistSort, setArtistSort] = useState('score_desc');

  // Capture Spotify OAuth redirect params
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const userId = params.get('user_id');
    if (userId) {
      const userData = {
        id: parseInt(userId, 10),
        name: params.get('display_name') || 'Spotify User',
        avatar: params.get('avatar_url') || null,
      };
      localStorage.setItem('palofy_user', JSON.stringify(userData));
      setUser(userData);
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const handleLogout = () => {
    localStorage.removeItem('palofy_user');
    setUser(null);
    setAlbums([]);
    setArtists([]);
  };

  const fetchData = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [albumsRes, artistsRes] = await Promise.all([
        fetch(`${API_URL}/api/ratings/${user.id}?estado=all`),
        fetch(`${API_URL}/api/stats/artists/${user.id}`),
      ]);

      if (!albumsRes.ok || !artistsRes.ok) {
        throw new Error('Server error');
      }

      const albumsData = await albumsRes.json();
      const artistsData = await artistsRes.json();
      setAlbums(albumsData);
      setArtists(artistsData);
    } catch (err) {
      showToast('Could not connect to the server (waking up if idle)');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user) {
      fetchData();
    }
  }, [user]);

  const handleSync = async () => {
    if (!user) return;
    setSyncing(true);
    try {
      const res = await fetch(`${API_URL}/api/sync/${user.id}`);
      if (!res.ok) throw new Error();
      const data = await res.json();
      const newCount = data.albumes_nuevos_detectados?.length || 0;
      const relistenCount = data.reescuchas_para_consultar?.length || 0;
      showToast(`Sync complete: ${newCount} new, ${relistenCount} re-listens`);
      fetchData();
    } catch (err) {
      showToast('Failed to sync with Spotify');
    } finally {
      setSyncing(false);
    }
  };

  const getScoreColor = (score) => {
    if (score >= 8.0) return 'bg-[#1DB954] text-black';
    if (score >= 5.5) return 'bg-amber-400 text-black';
    return 'bg-rose-500 text-white';
  };

  const uniqueAlbumArtists = useMemo(() => {
    const map = new Map();
    albums.forEach((a) => {
      if (a.artist && !map.has(a.artist.id)) {
        map.set(a.artist.id, a.artist.name);
      }
    });
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [albums]);

  const filteredAlbums = useMemo(() => {
    return albums
      .filter((item) => {
        if (albumSearch.trim()) {
          const q = albumSearch.toLowerCase();
          const matchTitle = item.title.toLowerCase().includes(q);
          const matchArtist = item.artist.name.toLowerCase().includes(q);
          if (!matchTitle && !matchArtist) return false;
        }
        if (selectedArtistFilter && item.artist.id !== selectedArtistFilter) {
          return false;
        }
        if (statusFilter === 'rated' && item.score === null) return false;
        if (statusFilter === 'unrated' && item.score !== null) return false;

        if (minAlbumScore !== '') {
          const min = parseFloat(minAlbumScore);
          if (item.score === null || item.score < min) return false;
        }
        if (listenedDateFilter) {
          if (!item.listened_date || !item.listened_date.startsWith(listenedDateFilter)) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => {
        if (albumSort === 'score_desc') {
          return (b.score ?? -1) - (a.score ?? -1);
        }
        if (albumSort === 'score_asc') {
          return (a.score ?? 999) - (b.score ?? 999);
        }
        if (albumSort === 'year_desc') {
          return (b.release_year ?? 0) - (a.release_year ?? 0);
        }
        return 0;
      });
  }, [
    albums,
    albumSearch,
    selectedArtistFilter,
    statusFilter,
    minAlbumScore,
    listenedDateFilter,
    albumSort,
  ]);

  const filteredArtists = useMemo(() => {
    return artists
      .filter((artist) => {
        if (artistSearch.trim()) {
          if (!artist.name.toLowerCase().includes(artistSearch.toLowerCase())) {
            return false;
          }
        }
        if (minArtistScore !== '') {
          if (
            artist.average_score === null ||
            artist.average_score < parseFloat(minArtistScore)
          ) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => {
        if (artistSort === 'total_desc') {
          return b.total_albums_count - a.total_albums_count;
        }
        if (artistSort === 'count_desc') {
          return b.rated_albums_count - a.rated_albums_count;
        }
        if (artistSort === 'name_asc') {
          return a.name.localeCompare(b.name);
        }
        return (b.average_score ?? -1) - (a.average_score ?? -1);
      });
  }, [artists, artistSearch, minArtistScore, artistSort]);

  const totalRatedAlbums = useMemo(
    () => albums.filter((item) => item.score !== null).length,
    [albums]
  );

  const totalRatedArtists = useMemo(
    () => artists.filter((artist) => artist.rated_albums_count > 0).length,
    [artists]
  );

  const resetAlbumFilters = () => {
    setAlbumSearch('');
    setSelectedArtistFilter('');
    setStatusFilter('all');
    setMinAlbumScore('');
    setListenedDateFilter('');
    setAlbumSort('recent');
  };

  /* ==========================================================================
     WELCOME / LOGIN SCREEN
     ========================================================================== */
  if (!user) {
    return (
      <div className="min-h-screen bg-[#121212] text-white flex flex-col items-center justify-center px-6 text-center">
        <div className="w-16 h-16 rounded-full bg-[#1DB954] flex items-center justify-center text-black mb-6 shadow-xl">
          <Disc size={36} />
        </div>
        <h1 className="text-3xl font-extrabold tracking-tight mb-2">Palofy</h1>
        <p className="text-sm text-[#B3B3B3] max-w-sm mb-8">
          Track your listened albums automatically from Spotify, rate them on a 1–10 scale, and discover your top-rated artists.
        </p>
        <a
          href={`${API_URL}/auth/login`}
          className="bg-[#1DB954] hover:bg-[#1ed760] text-black font-bold px-8 py-3.5 rounded-full text-sm transition shadow-lg"
        >
          Continue with Spotify
        </a>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#121212] text-white pb-24 md:pb-10">
      {/* Toast Notification */}
      {toast && (
        <div className="fixed top-4 right-4 z-50 bg-[#282828] border border-[#1DB954] text-white px-4 py-3 rounded-xl shadow-2xl text-sm font-medium">
          {toast}
        </div>
      )}

      {/* TOP HEADER */}
      <header className="sticky top-0 z-30 bg-[#121212]/90 backdrop-blur-md border-b border-white/10">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
          {/* Brand Logo */}
          <div
            onClick={() => setActiveTab('recent')}
            className="flex items-center gap-2.5 cursor-pointer"
          >
            <div className="w-8 h-8 rounded-full bg-[#1DB954] flex items-center justify-center text-black font-bold">
              <Disc size={20} />
            </div>
            <span className="font-bold text-lg tracking-tight">Palofy</span>
          </div>

          {/* Desktop Navigation */}
          <nav className="hidden md:flex items-center gap-2 bg-[#181818] p-1 rounded-full border border-white/5">
            {[
              { id: 'recent', label: 'Recent' },
              { id: 'albums', label: 'All Albums' },
              { id: 'artists', label: 'Artists' },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-4 py-1.5 rounded-full text-sm font-medium transition cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-[#1DB954] text-black font-semibold'
                    : 'text-[#B3B3B3] hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          {/* Primary Actions & Profile */}
          <div className="flex items-center gap-2">
            <button
              onClick={handleSync}
              disabled={syncing}
              className="flex items-center gap-1.5 bg-[#282828] hover:bg-[#333333] text-white px-3 py-2 rounded-full text-xs sm:text-sm font-medium transition cursor-pointer"
              title="Sync recent Spotify history"
            >
              <RefreshCw size={16} className={syncing ? 'animate-spin text-[#1DB954]' : ''} />
              <span className="hidden sm:inline">{syncing ? 'Syncing...' : 'Sync'}</span>
            </button>

            <button
              onClick={() => setIsSearchOpen(true)}
              className="flex items-center gap-1.5 bg-[#1DB954] hover:bg-[#1ed760] text-black px-3.5 py-2 rounded-full text-xs sm:text-sm font-bold transition cursor-pointer"
            >
              <Plus size={18} />
              <span>Add</span>
            </button>

            {user.avatar ? (
              <img
                src={user.avatar}
                alt={user.name}
                title={user.name}
                className="w-8 h-8 rounded-full object-cover border border-white/20 ml-1"
              />
            ) : (
              <div
                title={user.name}
                className="w-8 h-8 rounded-full bg-[#282828] border border-white/20 flex items-center justify-center text-xs font-bold text-[#1DB954] ml-1"
              >
                {user.name?.charAt(0).toUpperCase()}
              </div>
            )}

            <button
              onClick={handleLogout}
              className="text-[#B3B3B3] hover:text-white p-2 rounded-full hover:bg-[#282828] transition cursor-pointer"
              title="Log out"
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </header>

      {/* MAIN CONTENT */}
      <main className="max-w-6xl mx-auto px-4 pt-6">
        {loading ? (
          <div className="text-center py-20 text-[#B3B3B3]">Loading library...</div>
        ) : activeTab === 'recent' ? (
          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h1 className="text-xl font-bold">Recent Activity</h1>
                <p className="text-xs text-[#B3B3B3]">
                  {totalRatedAlbums} rated of {albums.length} logged albums
                </p>
              </div>
              <button
                onClick={() => setActiveTab('albums')}
                className="text-xs font-semibold text-[#1DB954] hover:underline cursor-pointer"
              >
                Filter all ({albums.length}) →
              </button>
            </div>

            {albums.length === 0 ? (
              <div className="text-center py-20 text-[#B3B3B3]">
                No albums logged yet. Hit Sync or Add an album manually.
              </div>
            ) : (
              <AlbumGrid
                items={albums.slice(0, 20)}
                onSelect={setSelectedRating}
                getScoreColor={getScoreColor}
              />
            )}
          </div>
        ) : activeTab === 'albums' ? (
          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h1 className="text-xl font-bold">All Albums</h1>
                <p className="text-xs text-[#B3B3B3]">
                  Showing {filteredAlbums.length} of {albums.length} albums ({totalRatedAlbums} rated)
                </p>
              </div>
              <button
                onClick={() => setShowAlbumFilters(!showAlbumFilters)}
                className="flex items-center gap-1.5 bg-[#282828] hover:bg-[#333333] px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer"
              >
                <SlidersHorizontal size={14} />
                <span>{showAlbumFilters ? 'Hide filters' : 'Filters'}</span>
              </button>
            </div>

            {showAlbumFilters && (
              <div className="bg-[#181818] border border-white/10 rounded-xl p-4 mb-6 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <input
                    type="text"
                    placeholder="Search title or artist..."
                    value={albumSearch}
                    onChange={(e) => setAlbumSearch(e.target.value)}
                    className="bg-[#282828] rounded-lg px-3 py-2 text-sm text-white placeholder-[#B3B3B3] focus:outline-none focus:ring-2 focus:ring-[#1DB954]"
                  />

                  <select
                    value={selectedArtistFilter}
                    onChange={(e) => setSelectedArtistFilter(e.target.value)}
                    className="bg-[#282828] rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#1DB954]"
                  >
                    <option value="">All Artists</option>
                    {uniqueAlbumArtists.map(([id, name]) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </select>

                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="bg-[#282828] rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#1DB954]"
                  >
                    <option value="all">Status: All (Rated & Unrated)</option>
                    <option value="rated">Rated only</option>
                    <option value="unrated">Unrated only</option>
                  </select>

                  <input
                    type="number"
                    step="0.5"
                    min="1"
                    max="10"
                    placeholder="Min rating (e.g. 8.0)"
                    value={minAlbumScore}
                    onChange={(e) => setMinAlbumScore(e.target.value)}
                    className="bg-[#282828] rounded-lg px-3 py-2 text-sm text-white placeholder-[#B3B3B3] focus:outline-none focus:ring-2 focus:ring-[#1DB954]"
                  />

                  <input
                    type="month"
                    value={listenedDateFilter}
                    onChange={(e) => setListenedDateFilter(e.target.value)}
                    title="Filter by listened month/year"
                    className="bg-[#282828] rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#1DB954]"
                  />

                  <select
                    value={albumSort}
                    onChange={(e) => setAlbumSort(e.target.value)}
                    className="bg-[#282828] rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#1DB954]"
                  >
                    <option value="recent">Sort: Most Recent</option>
                    <option value="score_desc">Sort: Highest Rating</option>
                    <option value="score_asc">Sort: Lowest Rating</option>
                    <option value="year_desc">Sort: Release Year (Newest)</option>
                  </select>
                </div>

                <div className="flex justify-end">
                  <button
                    onClick={resetAlbumFilters}
                    className="text-xs text-[#B3B3B3] hover:text-white underline cursor-pointer"
                  >
                    Reset filters
                  </button>
                </div>
              </div>
            )}

            {filteredAlbums.length === 0 ? (
              <div className="text-center py-16 text-[#B3B3B3]">
                No albums match your current filters.
              </div>
            ) : (
              <AlbumGrid
                items={filteredAlbums}
                onSelect={setSelectedRating}
                getScoreColor={getScoreColor}
              />
            )}
          </div>
        ) : (
          <div>
            <div className="mb-4">
              <h1 className="text-xl font-bold">Artists</h1>
              <p className="text-xs text-[#B3B3B3]">
                {totalRatedArtists} rated of {artists.length} artists
              </p>
            </div>

            <div className="bg-[#181818] border border-white/10 rounded-xl p-4 mb-6 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                placeholder="Search artist..."
                value={artistSearch}
                onChange={(e) => setArtistSearch(e.target.value)}
                className="bg-[#282828] rounded-lg px-3 py-2 text-sm text-white placeholder-[#B3B3B3] focus:outline-none focus:ring-2 focus:ring-[#1DB954]"
              />

              <input
                type="number"
                step="0.5"
                min="1"
                max="10"
                placeholder="Min average score (e.g. 8.0)"
                value={minArtistScore}
                onChange={(e) => setMinArtistScore(e.target.value)}
                className="bg-[#282828] rounded-lg px-3 py-2 text-sm text-white placeholder-[#B3B3B3] focus:outline-none focus:ring-2 focus:ring-[#1DB954]"
              />

              <select
                value={artistSort}
                onChange={(e) => setArtistSort(e.target.value)}
                className="bg-[#282828] rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#1DB954]"
              >
                <option value="score_desc">Sort: Highest Average</option>
                <option value="total_desc">Sort: Most Listened Albums</option>
                <option value="count_desc">Sort: Most Rated Albums</option>
                <option value="name_asc">Sort: Name (A - Z)</option>
              </select>
            </div>

            {filteredArtists.length === 0 ? (
              <div className="text-center py-16 text-[#B3B3B3]">
                No artists found matching your filters.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredArtists.map((artist, index) => (
                  <div
                    key={artist.artist_id}
                    onClick={() => {
                      setSelectedArtistFilter(artist.artist_id);
                      setActiveTab('albums');
                    }}
                    className="bg-[#181818] hover:bg-[#242424] p-4 rounded-xl flex items-center justify-between transition border border-white/5 cursor-pointer"
                    title="Click to view albums by this artist"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <span className="text-sm font-bold text-[#B3B3B3] w-5">#{index + 1}</span>
                      <img
                        src={artist.image_url || 'https://via.placeholder.com/64?text=Artist'}
                        alt={artist.name}
                        className="w-14 h-14 rounded-full object-cover bg-[#282828] shrink-0"
                      />
                      <div className="truncate">
                        <h3 className="font-bold text-white truncate">{artist.name}</h3>
                        <p className="text-xs text-[#B3B3B3]">
                          {artist.total_albums_count} listened • {artist.rated_albums_count} rated
                        </p>
                      </div>
                    </div>
                    {artist.average_score !== null ? (
                      <div
                        className={`px-3 py-1.5 rounded-lg font-extrabold text-sm shrink-0 ${getScoreColor(
                          artist.average_score
                        )}`}
                      >
                        {artist.average_score.toFixed(1)}
                      </div>
                    ) : (
                      <div className="px-2.5 py-1.5 rounded-lg font-semibold text-xs bg-[#282828] text-[#B3B3B3] shrink-0">
                        Unrated
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {/* MOBILE BOTTOM NAVIGATION */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-[#181818]/95 backdrop-blur-md border-t border-white/10 flex justify-around py-2">
        {[
          { id: 'recent', label: 'Recent', icon: Disc },
          { id: 'albums', label: 'All Albums', icon: Library },
          { id: 'artists', label: 'Artists', icon: Users },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex flex-col items-center gap-1 px-4 py-1 text-[11px] font-medium ${
                active ? 'text-[#1DB954]' : 'text-[#B3B3B3]'
              }`}
            >
              <Icon size={20} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* MODAL 1: RATE / EDIT ALBUM */}
      {selectedRating && (
        <RatingModal
          item={selectedRating}
          onClose={() => setSelectedRating(null)}
          onSaved={() => {
            setSelectedRating(null);
            fetchData();
            showToast('Entry updated');
          }}
        />
      )}

      {/* MODAL 2: MANUAL SPOTIFY SEARCH */}
      {isSearchOpen && (
        <SearchModal
          userId={user.id}
          onClose={() => setIsSearchOpen(false)}
          onAdded={() => {
            setIsSearchOpen(false);
            fetchData();
            showToast('Album added to library');
          }}
        />
      )}
    </div>
  );
}

/* ============================================================================
   REUSABLE ALBUM GRID
   ============================================================================ */
function AlbumGrid({ items, onSelect, getScoreColor }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 sm:gap-5">
      {items.map((item) => (
        <div
          key={item.rating_id}
          onClick={() => onSelect(item)}
          className="group bg-[#181818] hover:bg-[#242424] p-3 rounded-xl transition cursor-pointer border border-white/5 flex flex-col"
        >
          <div className="relative aspect-square mb-3 overflow-hidden rounded-lg bg-[#282828] shadow-lg">
            <img
              src={item.cover_url || 'https://via.placeholder.com/300?text=Album'}
              alt={item.title}
              className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
            />

            {item.score !== null ? (
              <span
                className={`absolute top-2 right-2 px-2 py-0.5 rounded-md text-xs font-extrabold shadow-md ${getScoreColor(
                  item.score
                )}`}
              >
                {item.score.toFixed(1)}
              </span>
            ) : (
              <span className="absolute top-2 right-2 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-black/80 text-[#B3B3B3] border border-white/10">
                Unrated
              </span>
            )}

            {item.pending_relisten_prompt && (
              <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-400 text-black shadow">
                Re-listened!
              </span>
            )}

            <div className="absolute bottom-2 left-2 flex items-center gap-1.5">
              {item.listened_before && (
                <span
                  className="bg-black/80 text-[#1DB954] p-1 rounded-md"
                  title="Listened before"
                >
                  <RotateCcw size={13} />
                </span>
              )}
              {item.review && (
                <span
                  className="bg-black/80 text-white p-1 rounded-md"
                  title="Has micro-review"
                >
                  <MessageSquare size={13} />
                </span>
              )}
            </div>
          </div>

          <h3 className="font-bold text-sm text-white line-clamp-1 group-hover:text-[#1DB954] transition">
            {item.title}
          </h3>
          <p className="text-xs text-[#B3B3B3] line-clamp-1 mt-0.5">
            {item.artist.name} {item.release_year ? `• ${item.release_year}` : ''}
          </p>

          <div className="mt-auto pt-2 flex items-center justify-between text-[11px] text-[#B3B3B3]">
            <span>{item.listened_date || 'No date'}</span>
            {item.previous_score !== null && (
              <span className="text-amber-400/90">Prev: {item.previous_score}</span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ============================================================================
   MODAL 1: RATE, RE-RATE OR DISCARD
   ============================================================================ */
function RatingModal({ item, onClose, onSaved }) {
  const [score, setScore] = useState(item.score ?? '');
  const [review, setReview] = useState(item.review ?? '');
  const [listenedDate, setListenedDate] = useState(
    item.listened_date || new Date().toISOString().split('T')[0]
  );
  const [listenedBefore, setListenedBefore] = useState(item.listened_before);
  const [saving, setSaving] = useState(false);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        score: score === '' ? null : parseFloat(score),
        review: review.trim() === '' ? null : review.trim(),
        listened_date: listenedDate || null,
        listened_before: listenedBefore,
        dismiss_relisten_prompt: true,
      };
      const res = await fetch(`${API_URL}/api/ratings/${item.rating_id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) onSaved();
    } finally {
      setSaving(false);
    }
  };

  const handleIgnore = async () => {
    await fetch(`${API_URL}/api/ratings/${item.rating_id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ignored: true }),
    });
    onSaved();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-[#181818] w-full max-w-md rounded-t-2xl sm:rounded-2xl p-5 border border-white/10 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-3">
            <img src={item.cover_url} alt={item.title} className="w-16 h-16 rounded-lg object-cover" />
            <div>
              <h2 className="font-bold text-base leading-tight">{item.title}</h2>
              <p className="text-xs text-[#B3B3B3] mt-0.5">{item.artist.name}</p>
              {item.previous_score !== null && (
                <p className="text-xs text-amber-400 mt-1">
                  Previous rating: {item.previous_score} ({item.previous_listened_date})
                </p>
              )}
            </div>
          </div>
          <button onClick={onClose} className="text-[#B3B3B3] hover:text-white p-1">
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#B3B3B3] mb-1">Rating (1.0 - 10.0)</label>
              <input
                type="number"
                step="0.1"
                min="1"
                max="10"
                placeholder="e.g. 8.5"
                value={score}
                onChange={(e) => setScore(e.target.value)}
                className="w-full bg-[#282828] rounded-lg px-3 py-2 text-white font-bold focus:outline-none focus:ring-2 focus:ring-[#1DB954]"
              />
            </div>

            <div>
              <label className="block text-xs text-[#B3B3B3] mb-1">Listened Date</label>
              <input
                type="date"
                value={listenedDate}
                onChange={(e) => setListenedDate(e.target.value)}
                className="w-full bg-[#282828] rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:ring-2 focus:ring-[#1DB954]"
              />
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-sm text-[#B3B3B3] cursor-pointer">
            <input
              type="checkbox"
              checked={listenedBefore}
              onChange={(e) => setListenedBefore(e.target.checked)}
              className="accent-[#1DB954] w-4 h-4"
            />
            <span>I have listened to this album before</span>
          </label>

          <div>
            <label className="block text-xs text-[#B3B3B3] mb-1">
              Micro-review ({review.length}/300)
            </label>
            <textarea
              rows="3"
              maxLength={300}
              placeholder="Your thoughts on this album..."
              value={review}
              onChange={(e) => setReview(e.target.value)}
              className="w-full bg-[#282828] rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#1DB954]"
            />
          </div>

          <div className="flex items-center justify-between pt-2 gap-2">
            <button
              type="button"
              onClick={handleIgnore}
              className="flex items-center gap-1.5 text-xs text-rose-400 hover:text-rose-300 px-3 py-2 cursor-pointer"
            >
              <Trash2 size={15} />
              <span>Discard</span>
            </button>

            <button
              type="submit"
              disabled={saving}
              className="flex items-center gap-1.5 bg-[#1DB954] hover:bg-[#1ed760] text-black font-bold px-5 py-2.5 rounded-full text-sm transition cursor-pointer"
            >
              <Check size={16} />
              <span>{saving ? 'Saving...' : 'Save changes'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ============================================================================
   MODAL 2: MANUAL SPOTIFY SEARCH
   ============================================================================ */
function SearchModal({ userId, onClose, onAdded }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [selectedAlbum, setSelectedAlbum] = useState(null);
  const [wantsToRate, setWantsToRate] = useState(true);
  const [score, setScore] = useState('');
  const [review, setReview] = useState('');
  const [listenedDate, setListenedDate] = useState(new Date().toISOString().split('T')[0]);
  const [listenedBefore, setListenedBefore] = useState(false);

  const handleSearch = async (e) => {
    e.preventDefault();
    if (!query.trim()) return;
    const res = await fetch(
      `${API_URL}/api/spotify/search/${userId}?q=${encodeURIComponent(query)}`
    );
    const data = await res.json();
    setResults(data);
  };

  const handleAddManual = async (e) => {
    e.preventDefault();
    const payload = {
      spotify_album_id: selectedAlbum.spotify_album_id,
      wants_to_rate: wantsToRate,
      score: wantsToRate && score !== '' ? parseFloat(score) : null,
      review: wantsToRate && review.trim() !== '' ? review.trim() : null,
      listened_date: listenedDate || null,
      listened_before: listenedBefore,
    };
    const res = await fetch(`${API_URL}/api/ratings/manual/${userId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.ok) onAdded();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-[#181818] w-full max-w-lg rounded-t-2xl sm:rounded-2xl p-5 border border-white/10 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-bold text-base">
            {selectedAlbum ? 'Log Album' : 'Search on Spotify'}
          </h2>
          <button onClick={onClose} className="text-[#B3B3B3] hover:text-white p-1">
            <X size={20} />
          </button>
        </div>

        {!selectedAlbum ? (
          <>
            <form onSubmit={handleSearch} className="flex gap-2 mb-4">
              <input
                type="text"
                placeholder="Album or artist name..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoFocus
                className="flex-1 bg-[#282828] rounded-full px-4 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#1DB954]"
              />
              <button
                type="submit"
                className="bg-[#1DB954] text-black p-2.5 rounded-full hover:bg-[#1ed760] cursor-pointer"
              >
                <Search size={18} />
              </button>
            </form>

            <div className="space-y-2 max-h-80 overflow-y-auto">
              {results.map((album) => (
                <div
                  key={album.spotify_album_id}
                  onClick={() => setSelectedAlbum(album)}
                  className="flex items-center gap-3 p-2 rounded-lg hover:bg-[#282828] cursor-pointer transition"
                >
                  <img
                    src={album.cover_url}
                    alt={album.title}
                    className="w-12 h-12 rounded object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-sm truncate">{album.title}</p>
                    <p className="text-xs text-[#B3B3B3] truncate">
                      {album.artist} • {album.release_year}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : (
          <form onSubmit={handleAddManual} className="space-y-4">
            <div className="flex items-center gap-3 bg-[#282828] p-3 rounded-xl">
              <img
                src={selectedAlbum.cover_url}
                alt={selectedAlbum.title}
                className="w-14 h-14 rounded-lg object-cover"
              />
              <div>
                <h3 className="font-bold text-sm">{selectedAlbum.title}</h3>
                <p className="text-xs text-[#B3B3B3]">{selectedAlbum.artist}</p>
              </div>
            </div>

            <label className="flex items-center justify-between bg-[#242424] p-3 rounded-xl cursor-pointer">
              <span className="text-sm font-medium">Do you want to rate this album now?</span>
              <input
                type="checkbox"
                checked={wantsToRate}
                onChange={(e) => setWantsToRate(e.target.checked)}
                className="accent-[#1DB954] w-5 h-5"
              />
            </label>

            {wantsToRate && (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs text-[#B3B3B3] mb-1">
                    Rating (1.0 - 10.0)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="1"
                    max="10"
                    required
                    placeholder="e.g. 9.0"
                    value={score}
                    onChange={(e) => setScore(e.target.value)}
                    className="w-full bg-[#282828] rounded-lg px-3 py-2 text-white font-bold focus:outline-none focus:ring-2 focus:ring-[#1DB954]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#B3B3B3] mb-1">Micro-review</label>
                  <textarea
                    rows="2"
                    maxLength={300}
                    placeholder="Optional comment..."
                    value={review}
                    onChange={(e) => setReview(e.target.value)}
                    className="w-full bg-[#282828] rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#1DB954]"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 items-center">
              <div>
                <label className="block text-xs text-[#B3B3B3] mb-1">Listened Date</label>
                <input
                  type="date"
                  value={listenedDate}
                  onChange={(e) => setListenedDate(e.target.value)}
                  className="w-full bg-[#282828] rounded-lg px-3 py-2 text-sm text-white"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-[#B3B3B3] pt-4 cursor-pointer">
                <input
                  type="checkbox"
                  checked={listenedBefore}
                  onChange={(e) => setListenedBefore(e.target.checked)}
                  className="accent-[#1DB954] w-4 h-4"
                />
                <span>Listened before</span>
              </label>
            </div>

            <div className="flex justify-between pt-2">
              <button
                type="button"
                onClick={() => setSelectedAlbum(null)}
                className="text-xs text-[#B3B3B3] hover:text-white px-3 py-2 cursor-pointer"
              >
                ← Back to search
              </button>
              <button
                type="submit"
                className="bg-[#1DB954] hover:bg-[#1ed760] text-black font-bold px-5 py-2.5 rounded-full text-sm cursor-pointer"
              >
                Save album
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}