import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Clock,
  Loader2,
  Mail,
  Search,
  Send,
  Trash2,
  Trophy,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { api } from '../services/api.ts';
import {
  FriendEntry,
  FriendRequestEntry,
  FriendSearchResult,
  LobbyInviteEntry,
  RoomState,
} from '../shared/types.ts';
import { SkinAvatar } from './SkinAvatar.tsx';

type FriendsTab = 'friends' | 'requests' | 'search';

interface FriendsScreenProps {
  wsConnected: boolean;
  serverWaking?: boolean;
  isLocalOfflineProfile: boolean;
  friends: FriendEntry[];
  incomingRequests: FriendRequestEntry[];
  outgoingRequests: FriendRequestEntry[];
  lobbyInvites: LobbyInviteEntry[];
  currentRoom: RoomState | null;
  loading: boolean;
  onRefreshFriends: () => Promise<void>;
  onRetryConnect?: () => void;
  onInviteFriend: (friendPlayerId: string) => void;
  onRespondLobbyInvite: (inviteId: string, accept: boolean) => void;
  onNotice: (msg: string) => void;
  onBack: () => void;
}

export const FriendsScreen: React.FC<FriendsScreenProps> = ({
  wsConnected,
  serverWaking = false,
  isLocalOfflineProfile,
  friends,
  incomingRequests,
  outgoingRequests,
  lobbyInvites,
  currentRoom,
  loading,
  onRefreshFriends,
  onRetryConnect,
  onInviteFriend,
  onRespondLobbyInvite,
  onNotice,
  onBack,
}) => {
  const [tab, setTab] = useState<FriendsTab>(() =>
    lobbyInvites.length > 0 || incomingRequests.length > 0 ? 'requests' : 'friends',
  );
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<FriendSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchTouched, setSearchTouched] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [invitedIds, setInvitedIds] = useState<Record<string, number>>({});

  useEffect(() => {
    void onRefreshFriends();
  }, [onRefreshFriends]);

  // Live debounced search against server database
  useEffect(() => {
    if (tab !== 'search' || isLocalOfflineProfile) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await api.searchFriends(trimmed);
        if (!cancelled) {
          setSearchResults(res.results);
          setSearchTouched(true);
        }
      } catch (err) {
        if (!cancelled) {
          onNotice(err instanceof Error ? err.message : 'Errore durante la ricerca.');
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 320);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, tab, isLocalOfflineProfile, onNotice]);

  const handleManualSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      onNotice('Inserisci almeno 2 caratteri per cercare.');
      return;
    }
    setSearching(true);
    try {
      const res = await api.searchFriends(trimmed);
      setSearchResults(res.results);
      setSearchTouched(true);
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Errore durante la ricerca.');
    } finally {
      setSearching(false);
    }
  };

  const handleSendRequest = async (targetPlayerId: string) => {
    setBusyId(targetPlayerId);
    try {
      const res = await api.sendFriendRequest(targetPlayerId);
      setSearchResults((prev) =>
        prev.map((item) => {
          if (item.playerId !== targetPlayerId) return item;
          if (res.status === 'accepted' || res.status === 'already_friends') {
            return { ...item, isFriend: true, requestSent: false, requestReceived: false };
          }
          return { ...item, requestSent: true };
        }),
      );
      await onRefreshFriends();
      onNotice(
        res.status === 'accepted'
          ? 'Amicizia stretta!'
          : res.status === 'already_friends'
            ? 'Siete già amici.'
            : 'Richiesta di amicizia inviata!',
      );
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Impossibile inviare richiesta.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRespondRequest = async (requestId: string, accept: boolean) => {
    setBusyId(requestId);
    try {
      await api.respondFriendRequest(requestId, accept);
      await onRefreshFriends();
      onNotice(accept ? 'Amico aggiunto alla lista!' : 'Richiesta rifiutata.');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Errore gestione richiesta.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelRequest = async (requestId: string) => {
    setBusyId(requestId);
    try {
      await api.cancelFriendRequest(requestId);
      await onRefreshFriends();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Errore annullamento richiesta.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRemoveFriend = async (friendId: string) => {
    setBusyId(friendId);
    try {
      await api.removeFriend(friendId);
      setConfirmRemoveId(null);
      await onRefreshFriends();
      onNotice('Amico rimosso.');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Errore rimozione amico.');
    } finally {
      setBusyId(null);
    }
  };

  const handleInvite = (friend: FriendEntry) => {
    onInviteFriend(friend.playerId);
    setInvitedIds((prev) => ({ ...prev, [friend.playerId]: Date.now() }));
  };

  const onlineCount = friends.filter((f) => f.online).length;
  const requestsBadgeCount = lobbyInvites.length + incomingRequests.length;
  const roomMemberIds = new Set(currentRoom?.members.map((m) => m.playerId) || []);

  return (
    <div className="h-full w-full flex flex-col game-backdrop text-white overflow-hidden">
      {/* Top Bar */}
      <header className="shrink-0 game-topbar px-safe px-2.5 sm:px-5 pt-safe compact-h:pt-1 pb-2 compact-h:pb-1 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="game-btn game-btn-red w-10 h-9 sm:w-12 sm:h-10 compact-h:w-9 compact-h:h-8 rounded-xl flex items-center justify-center shrink-0"
          aria-label="Indietro"
        >
          <ArrowLeft className="w-5 h-5 sm:w-6 sm:h-6 compact-h:w-4 compact-h:h-4 stroke-[3]" />
        </button>

        <h1 className="font-display text-base sm:text-2xl compact-h:text-base font-extrabold uppercase tracking-wide text-stroke-md flex items-center gap-2 min-w-0 truncate">
          <Users className="w-4 h-4 sm:w-6 sm:h-6 text-emerald-300 shrink-0" />
          <span className="truncate">Amici</span>
        </h1>

        <button
          type="button"
          onClick={() => {
            if (!wsConnected) onRetryConnect?.();
          }}
          disabled={wsConnected}
          className="shrink-0 flex items-center gap-1.5 rounded-full border-2 border-[#07153D] bg-[#06133A]/90 px-2.5 py-1 disabled:cursor-default"
        >
          <span
            className={`w-2.5 h-2.5 rounded-full ${
              wsConnected
                ? 'bg-emerald-400'
                : serverWaking
                  ? 'bg-amber-300 animate-pulse'
                  : 'bg-rose-400'
            }`}
          />
          <span className="font-display text-[10px] sm:text-xs font-extrabold">
            {wsConnected ? 'Online' : serverWaking ? 'Avvio...' : 'Offline'}
          </span>
        </button>
      </header>

      {/* Tabs Strip */}
      <div className="shrink-0 px-safe px-2.5 sm:px-6 pt-2.5 compact-h:pt-1.5 pb-1.5 compact-h:pb-1">
        <div className="max-w-[880px] mx-auto grid grid-cols-3 gap-1.5 sm:gap-2.5">
          <button
            type="button"
            onClick={() => setTab('friends')}
            className={`game-btn py-2 compact-h:py-1 px-2 rounded-xl font-display text-[11px] sm:text-sm compact-h:text-[11px] font-extrabold text-stroke-sm flex items-center justify-center gap-1.5 ${
              tab === 'friends' ? 'game-btn-yellow' : 'bg-[#06133A]/90 text-sky-100'
            }`}
          >
            <Users className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="truncate">Lista ({friends.length})</span>
            {onlineCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-emerald-500 border border-[#07153D] text-[9px] sm:text-[10px] font-mono-num text-[#052e16] leading-none">
                {onlineCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setTab('requests')}
            className={`relative game-btn py-2 compact-h:py-1 px-2 rounded-xl font-display text-[11px] sm:text-sm compact-h:text-[11px] font-extrabold text-stroke-sm flex items-center justify-center gap-1.5 ${
              tab === 'requests' ? 'game-btn-yellow' : 'bg-[#06133A]/90 text-sky-100'
            }`}
          >
            <Mail className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="truncate">Inviti</span>
            {requestsBadgeCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-rose-500 border border-[#07153D] text-[9px] sm:text-[10px] font-mono-num text-white leading-none">
                {requestsBadgeCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setTab('search')}
            className={`game-btn py-2 compact-h:py-1 px-2 rounded-xl font-display text-[11px] sm:text-sm compact-h:text-[11px] font-extrabold text-stroke-sm flex items-center justify-center gap-1.5 ${
              tab === 'search' ? 'game-btn-yellow' : 'bg-[#06133A]/90 text-sky-100'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="truncate">Aggiungi</span>
          </button>
        </div>
      </div>

      {/* Main Scrollable Content */}
      <div className="flex-1 min-h-0 overflow-y-auto px-safe px-2.5 sm:px-6 py-2 compact-h:py-1.5 pb-safe">
        <div className="max-w-[880px] mx-auto space-y-3 compact-h:space-y-2">
          {isLocalOfflineProfile && (
            <div className="game-panel rounded-2xl p-3.5 text-center space-y-1.5">
              <p className="font-display text-sm font-extrabold text-amber-300 text-stroke-sm">
                Connessione al Server Richiesta
              </p>
              <p className="text-xs font-bold text-sky-100/90">
                Connettiti a Internet per cercare giocatori, sincronizzare gli amici e inviare inviti in tempo reale.
              </p>
            </div>
          )}

          {/* TAB 1: FRIENDS LIST */}
          {tab === 'friends' && (
            <>
              <div className="flex items-center justify-between gap-2 px-1">
                <p className="text-[11px] sm:text-xs font-extrabold text-sky-100">
                  Amici online: <span className="text-emerald-300 font-mono-num">{onlineCount}</span> /{' '}
                  <span className="font-mono-num">{friends.length}</span>
                </p>
                {currentRoom && !currentRoom.isPublic && (
                  <span className="px-2.5 py-0.5 rounded-full bg-amber-300/20 border border-amber-300/60 text-[10px] sm:text-xs font-extrabold text-amber-200">
                    Lobby Privata #{currentRoom.code}
                  </span>
                )}
              </div>

              {loading && friends.length === 0 ? (
                <div className="game-panel rounded-2xl p-6 flex items-center justify-center gap-2 text-sm font-bold text-sky-100">
                  <Loader2 className="w-4 h-4 animate-spin text-amber-300" />
                  <span>Caricamento lista amici...</span>
                </div>
              ) : friends.length === 0 ? (
                <div className="game-panel rounded-2xl p-5 sm:p-6 text-center space-y-3">
                  <div className="w-12 h-12 mx-auto rounded-2xl bg-[#06133A] border-2 border-[#38BDF8]/50 flex items-center justify-center">
                    <Users className="w-6 h-6 text-sky-300" />
                  </div>
                  <div className="space-y-1">
                    <h2 className="font-display text-base sm:text-lg font-extrabold text-stroke-sm">
                      Nessun amico ancora
                    </h2>
                    <p className="text-xs font-bold text-sky-100/85 max-w-[340px] mx-auto">
                      Cerca i tuoi amici per nome utente per vedere i loro trofei, se sono online e invitarli nelle lobby private!
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab('search')}
                    className="game-btn game-btn-cyan px-4 py-2 rounded-xl font-display text-xs sm:text-sm font-extrabold uppercase text-stroke-sm inline-flex items-center gap-1.5"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>Cerca Giocatori</span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 min-[580px]:grid-cols-2 gap-2.5 sm:gap-3">
                  {friends.map((friend) => {
                    const alreadyInLobby = roomMemberIds.has(friend.playerId);
                    const justInvited = Boolean(
                      invitedIds[friend.playerId] && Date.now() - invitedIds[friend.playerId] < 10000,
                    );
                    const isConfirmingRemove = confirmRemoveId === friend.playerId;

                    return (
                      <div
                        key={friend.playerId}
                        className="game-panel rounded-2xl p-2.5 sm:p-3 compact-h:p-2 flex items-center gap-2.5 sm:gap-3"
                      >
                        <SkinAvatar
                          skin={friend.equippedSkin}
                          online={friend.online}
                          showStatusDot
                          sizeClass="w-11 h-11 sm:w-13 sm:h-13 compact-h:w-10 compact-h:h-10"
                        />

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-display text-sm sm:text-base compact-h:text-xs font-extrabold truncate text-white text-stroke-sm">
                              {friend.username}
                            </span>
                            <span className="font-mono-num text-[10px] font-extrabold text-sky-300 shrink-0">
                              Lv.{friend.level}
                            </span>
                          </div>

                          <div className="mt-0.5 flex items-center flex-wrap gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[9px] sm:text-[10px] font-extrabold uppercase leading-none ${
                                friend.online
                                  ? friend.inRoom
                                    ? 'bg-sky-500/25 border-sky-300/60 text-sky-200'
                                    : 'bg-emerald-500/25 border-emerald-400/60 text-emerald-300'
                                  : 'bg-slate-800/80 border-slate-600/60 text-slate-300'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  friend.online
                                    ? friend.inRoom
                                      ? 'bg-sky-300'
                                      : 'bg-emerald-400'
                                    : 'bg-slate-400'
                                }`}
                              />
                              {friend.online
                                ? friend.inRoom
                                  ? 'In Lobby'
                                  : 'Online'
                                : 'Offline'}
                            </span>

                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#06133A]/90 border border-[#07153D] text-[10px] font-mono-num font-extrabold text-yellow-300 leading-none">
                              <Trophy className="w-3 h-3 text-yellow-300 shrink-0" />
                              {friend.wins}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {alreadyInLobby ? (
                            <span className="px-2 py-1.5 rounded-xl bg-emerald-500/25 border border-emerald-400/60 font-display text-[10px] sm:text-xs font-extrabold text-emerald-200">
                              In Lobby
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={!friend.online || !wsConnected || (currentRoom?.isPublic ?? false)}
                              onClick={() => handleInvite(friend)}
                              className={`game-btn px-2.5 sm:px-3 py-1.5 sm:py-2 compact-h:py-1 rounded-xl font-display text-[11px] sm:text-xs font-extrabold uppercase text-stroke-sm flex items-center gap-1 disabled:opacity-40 ${
                                justInvited ? 'game-btn-green' : 'game-btn-yellow'
                              }`}
                              title={
                                !friend.online
                                  ? 'Amico offline'
                                  : currentRoom?.isPublic
                                    ? 'Gli inviti funzionano nelle lobby private'
                                    : 'Invita nella tua lobby privata'
                              }
                            >
                              {justInvited ? (
                                <>
                                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                                  <span>Inviato</span>
                                </>
                              ) : (
                                <>
                                  <Send className="w-3.5 h-3.5" />
                                  <span>Invita</span>
                                </>
                              )}
                            </button>
                          )}

                          {isConfirmingRemove ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={busyId === friend.playerId}
                                onClick={() => handleRemoveFriend(friend.playerId)}
                                className="game-btn game-btn-red px-2 py-1.5 rounded-xl font-display text-[10px] font-extrabold uppercase text-stroke-sm"
                              >
                                Elimina
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmRemoveId(null)}
                                className="game-btn bg-[#06133A] w-8 h-8 rounded-xl flex items-center justify-center"
                                aria-label="Annulla"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveId(friend.playerId)}
                              className="game-btn bg-[#06133A]/90 w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center text-rose-300"
                              aria-label={`Rimuovi ${friend.username}`}
                            >
                              <Trash2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* TAB 2: LOBBY INVITES & FRIEND REQUESTS */}
          {tab === 'requests' && (
            <div className="space-y-3.5">
              {/* Lobby Invites Section */}
              <section className="game-panel rounded-2xl overflow-hidden">
                <div className="game-panel-header px-3.5 py-2 flex items-center justify-between">
                  <h2 className="font-display text-xs sm:text-sm font-extrabold uppercase text-stroke-sm flex items-center gap-1.5">
                    <Send className="w-3.5 h-3.5 text-amber-300" />
                    <span>Inviti Lobby Privata</span>
                  </h2>
                  <span className="font-mono-num text-[11px] font-extrabold text-amber-300">
                    {lobbyInvites.length}
                  </span>
                </div>

                <div className="p-2.5 sm:p-3 space-y-2">
                  {lobbyInvites.length === 0 ? (
                    <p className="text-xs font-bold text-sky-200/75 text-center py-2">
                      Nessun invito lobby attivo al momento.
                    </p>
                  ) : (
                    lobbyInvites.map((inv) => (
                      <div
                        key={inv.id}
                        className="rounded-xl bg-[#06133A]/90 border-2 border-amber-300/60 p-2.5 flex items-center gap-2.5"
                      >
                        <SkinAvatar skin={inv.fromSkin} online showStatusDot sizeClass="w-10 h-10 sm:w-11 sm:h-11" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-display text-sm font-extrabold truncate text-white">
                              {inv.fromUsername}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-amber-300/20 border border-amber-300/60 font-mono-num text-[10px] font-extrabold text-amber-200">
                              #{inv.roomCode}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-[11px] font-bold text-sky-200 mt-0.5">
                            <span>Circuito Gran Premio</span>
                            <span className="inline-flex items-center gap-0.5 text-yellow-300 font-mono-num font-extrabold">
                              <Trophy className="w-3 h-3" /> {inv.fromWins}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={!wsConnected}
                            onClick={() => onRespondLobbyInvite(inv.id, true)}
                            className="game-btn game-btn-green px-2.5 sm:px-3 py-1.5 rounded-xl font-display text-xs font-extrabold uppercase text-stroke-sm flex items-center gap-1"
                          >
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                            <span>Entra</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onRespondLobbyInvite(inv.id, false)}
                            className="game-btn game-btn-red w-8 h-8 rounded-xl flex items-center justify-center"
                            aria-label="Rifiuta invito"
                          >
                            <X className="w-4 h-4 stroke-[3]" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </section>

              {/* Incoming Friend Requests */}
              <section className="game-panel rounded-2xl overflow-hidden">
                <div className="game-panel-header px-3.5 py-2 flex items-center justify-between">
                  <h2 className="font-display text-xs sm:text-sm font-extrabold uppercase text-stroke-sm flex items-center gap-1.5">
                    <UserPlus className="w-3.5 h-3.5 text-emerald-300" />
                    <span>Richieste Ricevute</span>
                  </h2>
                  <span className="font-mono-num text-[11px] font-extrabold text-emerald-300">
                    {incomingRequests.length}
                  </span>
                </div>

                <div className="p-2.5 sm:p-3 space-y-2">
                  {incomingRequests.length === 0 ? (
                    <p className="text-xs font-bold text-sky-200/75 text-center py-2">
                      Nessuna richiesta di amicizia in attesa.
                    </p>
                  ) : (
                    incomingRequests.map((req) => (
                      <div
                        key={req.id}
                        className="rounded-xl bg-[#06133A]/90 border-2 border-[#07153D] p-2.5 flex items-center gap-2.5"
                      >
                        <SkinAvatar
                          skin={req.equippedSkin}
                          online={req.online}
                          showStatusDot
                          sizeClass="w-10 h-10 sm:w-11 sm:h-11"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-display text-sm font-extrabold truncate text-white">
                              {req.username}
                            </span>
                            <span className="text-[10px] font-mono-num font-extrabold text-sky-300">
                              Lv.{req.level}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-[10px] font-bold mt-0.5">
                            <span className={req.online ? 'text-emerald-300' : 'text-slate-400'}>
                              {req.online ? 'Online' : 'Offline'}
                            </span>
                            <span className="inline-flex items-center gap-0.5 text-yellow-300 font-mono-num font-extrabold">
                              <Trophy className="w-3 h-3" /> {req.wins}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={busyId === req.id}
                            onClick={() => handleRespondRequest(req.id, true)}
                            className="game-btn game-btn-green px-2.5 sm:px-3 py-1.5 rounded-xl font-display text-xs font-extrabold uppercase text-stroke-sm flex items-center gap-1"
                          >
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                            <span>Accetta</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyId === req.id}
                            onClick={() => handleRespondRequest(req.id, false)}
                            className="game-btn game-btn-red w-8 h-8 rounded-xl flex items-center justify-center"
                            aria-label="Rifiuta richiesta"
                          >
                            <X className="w-4 h-4 stroke-[3]" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </section>

              {/* Outgoing Requests */}
              {outgoingRequests.length > 0 && (
                <section className="game-panel rounded-2xl overflow-hidden">
                  <div className="game-panel-header px-3.5 py-2 flex items-center justify-between">
                    <h2 className="font-display text-xs sm:text-sm font-extrabold uppercase text-stroke-sm flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-sky-300" />
                      <span>Richieste Inviate</span>
                    </h2>
                    <span className="font-mono-num text-[11px] font-extrabold text-sky-300">
                      {outgoingRequests.length}
                    </span>
                  </div>
                  <div className="p-2.5 sm:p-3 space-y-2">
                    {outgoingRequests.map((req) => (
                      <div
                        key={req.id}
                        className="rounded-xl bg-[#06133A]/90 border-2 border-[#07153D] p-2.5 flex items-center gap-2.5"
                      >
                        <SkinAvatar
                          skin={req.equippedSkin}
                          online={req.online}
                          showStatusDot
                          sizeClass="w-10 h-10"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="font-display text-sm font-extrabold truncate text-white">
                            {req.username}
                          </p>
                          <p className="text-[10px] font-bold text-amber-200/90 flex items-center gap-2">
                            <span>In attesa di risposta</span>
                            <span className="inline-flex items-center gap-0.5 text-yellow-300 font-mono-num">
                              <Trophy className="w-3 h-3" /> {req.wins}
                            </span>
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busyId === req.id}
                          onClick={() => handleCancelRequest(req.id)}
                          className="game-btn game-btn-red px-2.5 py-1.5 rounded-xl font-display text-[11px] font-extrabold uppercase text-stroke-sm"
                        >
                          Annulla
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          {/* TAB 3: SEARCH & ADD FRIENDS */}
          {tab === 'search' && (
            <div className="space-y-3">
              <form
                onSubmit={handleManualSearch}
                className="game-panel rounded-2xl p-2.5 sm:p-3 flex items-center gap-2"
              >
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-sky-300 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    maxLength={20}
                    placeholder="Cerca nome pilota (es. Pilota_1234)..."
                    className="w-full pl-9 pr-3 py-2 sm:py-2.5 rounded-xl bg-[#06133A]/90 border-2 border-[#07153D] text-xs sm:text-sm font-bold text-white placeholder:text-sky-200/55 focus:outline-none focus:ring-2 focus:ring-sky-300"
                  />
                </div>
                <button
                  type="submit"
                  disabled={searching || query.trim().length < 2 || isLocalOfflineProfile}
                  className="game-btn game-btn-yellow px-3.5 sm:px-5 py-2 sm:py-2.5 rounded-xl font-display text-xs sm:text-sm font-extrabold uppercase text-stroke-sm shrink-0 disabled:opacity-50 flex items-center gap-1.5"
                >
                  {searching ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Search className="w-4 h-4" />
                  )}
                  <span>Cerca</span>
                </button>
              </form>

              {query.trim().length < 2 ? (
                <div className="game-panel rounded-2xl p-5 text-center space-y-1">
                  <p className="font-display text-sm font-extrabold text-sky-200">
                    Trova nuovi compagni di squadra
                  </p>
                  <p className="text-xs font-bold text-sky-100/75">
                    Digita almeno 2 lettere del nome di un giocatore per inviare una richiesta di amicizia.
                  </p>
                </div>
              ) : searching && searchResults.length === 0 ? (
                <div className="game-panel rounded-2xl p-5 flex items-center justify-center gap-2 text-xs sm:text-sm font-bold text-sky-100">
                  <Loader2 className="w-4 h-4 animate-spin text-amber-300" />
                  <span>Ricerca in corso...</span>
                </div>
              ) : searchTouched && searchResults.length === 0 ? (
                <div className="game-panel rounded-2xl p-5 text-center">
                  <p className="font-display text-sm font-extrabold text-amber-200">
                    Nessun giocatore trovato per &ldquo;{query.trim()}&rdquo;
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 min-[580px]:grid-cols-2 gap-2.5">
                  {searchResults.map((res) => (
                    <div
                      key={res.playerId}
                      className="game-panel rounded-2xl p-2.5 sm:p-3 flex items-center gap-2.5"
                    >
                      <SkinAvatar
                        skin={res.equippedSkin}
                        online={res.online}
                        showStatusDot
                        sizeClass="w-11 h-11 sm:w-12 sm:h-12"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-display text-sm font-extrabold truncate text-white text-stroke-sm">
                            {res.username}
                          </span>
                          <span className="text-[10px] font-mono-num font-extrabold text-sky-300">
                            Lv.{res.level}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span
                            className={`text-[10px] font-extrabold ${
                              res.online ? 'text-emerald-300' : 'text-slate-400'
                            }`}
                          >
                            {res.online ? 'Online' : 'Offline'}
                          </span>
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-mono-num font-extrabold text-yellow-300">
                            <Trophy className="w-3 h-3" /> {res.wins}
                          </span>
                        </div>
                      </div>

                      {res.isFriend ? (
                        <span className="px-2.5 py-1.5 rounded-xl bg-emerald-500/25 border border-emerald-400/60 font-display text-[11px] font-extrabold text-emerald-200 flex items-center gap-1 shrink-0">
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>Amico</span>
                        </span>
                      ) : res.requestSent ? (
                        <span className="px-2.5 py-1.5 rounded-xl bg-amber-400/20 border border-amber-300/60 font-display text-[11px] font-extrabold text-amber-200 shrink-0">
                          Inviata
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === res.playerId}
                          onClick={() => handleSendRequest(res.playerId)}
                          className={`game-btn px-3 py-1.5 rounded-xl font-display text-xs font-extrabold uppercase text-stroke-sm flex items-center gap-1 shrink-0 ${
                            res.requestReceived ? 'game-btn-green' : 'game-btn-cyan'
                          }`}
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>{res.requestReceived ? 'Accetta' : 'Aggiungi'}</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
