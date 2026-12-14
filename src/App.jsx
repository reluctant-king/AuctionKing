import React, { useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_BASE, DEFAULT_PURSE, seedPlayers, seedTeams } from "./data";
import wc2026Logo from "./components/WC2026.png";
import AuctionProgress from "./components/AuctionProgress";
import CircularCountdownTimer from "./components/CircularCountdownTimer";

const STORAGE_KEY = "winter-cup-2026-auction-v1";
const BID_TIMER_SECONDS = 30;
const BID_EXTENSION_SECONDS = 5;
// auto-spin removed by admin flow
const API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");
const apiUrl = (path) => `${API_BASE}${path}`;
const uid = () => Math.random().toString(36).slice(2, 10);

const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const money = (n) => Number(n || 0).toLocaleString("en-IN");

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function saveState(state) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function initials(name="") {
  return name.split(" ").filter(Boolean).map(p => p[0]).slice(0,2).join("").toUpperCase() || "?";
}

function SafeImg({ src, alt, className, style, fallback = null }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [src]);
  if (!src || broken) return fallback;
  return <img className={className} style={style} src={src} alt={alt} onError={() => setBroken(true)} />;
}

function playTone(type="tick") {
  // lightweight audio feedback using WebAudio
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = playTone.ctx || (playTone.ctx = new Ctx());
    if (ctx.state === "suspended") ctx.resume();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.connect(g); g.connect(ctx.destination);
    const now = ctx.currentTime;
    if (type === "tick") {
      o.type="triangle"; o.frequency.setValueAtTime(700, now); o.frequency.exponentialRampToValueAtTime(220, now+0.04);
      g.gain.setValueAtTime(0.07, now); g.gain.exponentialRampToValueAtTime(0.001, now+0.05);
      o.start(now); o.stop(now+0.05);
    } else if (type === "reveal") {
      o.type="sine"; o.frequency.setValueAtTime(523, now); o.frequency.exponentialRampToValueAtTime(1046, now+0.18);
      g.gain.setValueAtTime(0.12, now); g.gain.exponentialRampToValueAtTime(0.001, now+0.35);
      o.start(now); o.stop(now+0.36);
    } else if (type === "sold") {
      o.type="square"; o.frequency.setValueAtTime(440, now);
      o.frequency.setValueAtTime(660, now+0.08); o.frequency.setValueAtTime(880, now+0.16);
      g.gain.setValueAtTime(0.06, now); g.gain.exponentialRampToValueAtTime(0.001, now+0.45);
      o.start(now); o.stop(now+0.46);
    } else if (type === "unsold") {
      o.type="sawtooth"; o.frequency.setValueAtTime(220, now); o.frequency.exponentialRampToValueAtTime(120, now+0.2);
      g.gain.setValueAtTime(0.05, now); g.gain.exponentialRampToValueAtTime(0.001, now+0.25);
      o.start(now); o.stop(now+0.26);
    }
  } catch {}
}

const WEDGE_COLORS = ["#0D3833","#12423C","#1A4F48","#0F3A35","#163F39","#1F5A52","#0B322D","#265C54","#133E39","#1A5A52"];

function normalizePlayers(list, fallbackBase = DEFAULT_BASE) {
  const arr = Array.isArray(list) ? list : [];
  const used = new Set();
  let nextNum = arr.reduce((m,p)=> {
    const number = Number(p?.number);
    return Number.isSafeInteger(number) ? Math.max(m, number) : m;
  }, 0) + 1;
  return arr.map((p, i) => {
    let n = Number(p?.number);
    if (!Number.isSafeInteger(n) || n <= 0 || used.has(n)) {
      while (used.has(nextNum)) nextNum += 1;
      n = nextNum++;
    }
    used.add(n);
    return {
      id: p?.id || `p-${uid()}`,
      number: n,
      name: p?.name || `Player #${n}`,
      role: p?.role || "All-Rounder",
      place: p?.place || "",
      mobile: p?.mobile || "",
      basePrice: Number.isFinite(Number(p?.basePrice)) ? Number(p.basePrice) : fallbackBase,
      photo: p?.photo || "",
      status: ["available","sold","unsold"].includes(p?.status) ? p.status : "available",
      soldTo: p?.soldTo ?? null,
      soldAmount: Number(p?.soldAmount) || 0,
    };
  });
}
function normalizeTeams(list, fallbackBudget = DEFAULT_PURSE) {
  const arr = Array.isArray(list) ? list : [];
  const used = new Set();
  return arr.map((t, i) => {
    let id = typeof t?.id === "string" && t.id && !used.has(t.id) ? t.id : `t-${uid()}`;
    while (used.has(id)) id = `t-${uid()}`;
    used.add(id);
    return {
      id,
      name: t?.name || `Team ${i+1}`,
      budget: Number.isFinite(Number(t?.budget)) ? Number(t.budget) : fallbackBudget,
      balance: Number.isFinite(Number(t?.balance)) ? Math.max(0, Number(t.balance)) : fallbackBudget,
      logo: t?.logo || "",
      color: t?.color || "#F2B632",
    };
  });
}

const ADMIN_EMAIL = import.meta.env.VITE_ADMIN_EMAIL || "admin@wintercup.com";
const ADMIN_PIN = import.meta.env.VITE_ADMIN_PIN || "admin123";

function getModeFromLocation() {
  const p = new URLSearchParams(window.location.search);
  const m = (p.get("mode") || "").toLowerCase();
  const path = (window.location.pathname.toLowerCase().replace(/\/+$/, '') || '/');
  if (path.endsWith("/admin")) return "admin";
  if (m === "admin" || window.location.hash === "#admin") return "admin";
  // default: viewer/home
  return "viewer";
}

function getViewerScreenFromLocation() {
  const page = new URLSearchParams(window.location.search).get("page");
  return page === "auction" || page === "teams" ? page : "landing";
}

export default function App() {
  const saved = loadState();
  const initialMode = getModeFromLocation();
  const [adminAuthed, setAdminAuthed] = useState(() => sessionStorage.getItem("wc_admin_authed") === "1");
  const [mode, setMode] = useState(initialMode); // admin | viewer
  const [adminEmailInput, setAdminEmailInput] = useState("");
  const [adminPinInput, setAdminPinInput] = useState("");
  const [loginError, setLoginError] = useState("");

  const isAdmin = mode === "admin" && adminAuthed;
  const isViewer = mode === "viewer";
  const clientIdRef = useRef(uid());
  const bcRef = useRef(null);
  const applyingRemote = useRef(false);

  
  const [screen, setScreen] = useState(getModeFromLocation()==="viewer" ? getViewerScreenFromLocation() : "setup"); // landing | setup | auction | teams
  const [players, setPlayers] = useState(normalizePlayers(saved?.players || seedPlayers(12), saved?.defaultBase ?? DEFAULT_BASE));
  const [teams, setTeams] = useState(normalizeTeams(saved?.teams || seedTeams(8, DEFAULT_PURSE), saved?.defaultBudget ?? DEFAULT_PURSE));
  const [defaultBase, setDefaultBase] = useState(saved?.defaultBase ?? DEFAULT_BASE);
  const [defaultBudget, setDefaultBudget] = useState(saved?.defaultBudget ?? DEFAULT_PURSE);

  // auction runtime
  const [activePlayerId, setActivePlayerId] = useState(saved?.activePlayerId ?? null);
  const [currentBid, setCurrentBid] = useState(saved?.currentBid ?? DEFAULT_BASE);
  const [selectedTeamId, setSelectedTeamId] = useState(saved?.selectedTeamId ?? null);
  const [isSpinning, setIsSpinning] = useState(false);
  const [wheelRotation, setWheelRotation] = useState(Number.isFinite(Number(saved?.wheelRotation)) ? Number(saved.wheelRotation) : 0); // radians
  const [lastSold, setLastSold] = useState(saved?.lastSold ?? null);
  const [soldStamp, setSoldStamp] = useState(false);
  const [auctionPaused, setAuctionPaused] = useState(Boolean(saved?.auctionPaused));
  const [revealKey, setRevealKey] = useState(0);
  const [cardFlipped, setCardFlipped] = useState(false);
  const [soldAnim, setSoldAnim] = useState(null); // null | 'punch' | 'shake' | 'tuck'
  const [bidBumpKey, setBidBumpKey] = useState(0);
  const [flashTeamId, setFlashTeamId] = useState(null);
  const [dropTeamId, setDropTeamId] = useState(null);
  const [justSoldId, setJustSoldId] = useState(null);
  const [justUnsoldId, setJustUnsoldId] = useState(null);

  useEffect(() => {
    const syncScreenWithLocation = () => {
      const nextMode = getModeFromLocation();
      setMode(nextMode);
      setScreen(nextMode === "viewer" ? getViewerScreenFromLocation() : "setup");
    };
    window.addEventListener("popstate", syncScreenWithLocation);
    return () => window.removeEventListener("popstate", syncScreenWithLocation);
  }, []);

  // UI
  const [showBalances, setShowBalances] = useState(false);
  const [showEnded, setShowEnded] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [confettiOn, setConfettiOn] = useState(false);
  const [soundOn, setSoundOn] = useState(saved?.soundOn ?? true);

  // setup inputs (typed counts)
  const [playerCountInput, setPlayerCountInput] = useState(String((saved?.players || seedPlayers(12)).length));
  const [teamCountInput, setTeamCountInput] = useState(String((saved?.teams || seedTeams(8)).length));
  const [budgetInput, setBudgetInput] = useState(String(saved?.defaultBudget ?? DEFAULT_PURSE));
  const [baseInput, setBaseInput] = useState(String(saved?.defaultBase ?? DEFAULT_BASE));
  const [playerNumberDrafts, setPlayerNumberDrafts] = useState({});

  const canvasRef = useRef(null);
  const photoUploadRef = useRef(null);
  const bidTimerRef = useRef(null);
  const previousBidRef = useRef(currentBid);
  const previousBidPlayerIdRef = useRef(activePlayerId);
  const spinReq = useRef(null);
  const lastTickRef = useRef(-1);
  const confettiRef = useRef(null);

  const availablePlayers = useMemo(() => players.filter(p => p.status === "available"), [players]);
  const soldPlayers = useMemo(() => players.filter(p => p.status === "sold"), [players]);
  const unsoldPlayers = useMemo(() => players.filter(p => p.status === "unsold"), [players]);
  const activePlayer = useMemo(() => players.find(p => p.id === activePlayerId) || null, [players, activePlayerId]);
  const selectedTeam = useMemo(() => teams.find(t => t.id === selectedTeamId) || null, [teams, selectedTeamId]);

  const rotRef = useRef(wheelRotation);
  const availRef = useRef(availablePlayers);
  const spinningRef = useRef(isSpinning);
  const activeRef = useRef(activePlayer);
  const soldStampRef = useRef(soldStamp);
  const auctionPausedRef = useRef(auctionPaused);

  const snapshotRef = useRef(null);
  const getSnapshot = () => ({
    players, teams, defaultBase, defaultBudget, activePlayerId, currentBid, selectedTeamId, lastSold, soundOn,
    soldStamp, auctionPaused, wheelRotation: rotRef.current, showEnded,
  });
  snapshotRef.current = getSnapshot();

  const applySnapshot = (snap) => {
    if (!snap || typeof snap !== "object") return;
    applyingRemote.current = true;
    if (Array.isArray(snap.players)) setPlayers(normalizePlayers(snap.players, snap.defaultBase ?? defaultBase));
    if (Array.isArray(snap.teams)) setTeams(normalizeTeams(snap.teams, snap.defaultBudget ?? defaultBudget));
    if (Number.isFinite(Number(snap.defaultBase))) setDefaultBase(Number(snap.defaultBase));
    if (Number.isFinite(Number(snap.defaultBudget))) setDefaultBudget(Number(snap.defaultBudget));
    if ("activePlayerId" in snap) setActivePlayerId(snap.activePlayerId ?? null);
    if (Number.isFinite(Number(snap.currentBid))) setCurrentBid(Number(snap.currentBid));
    if ("selectedTeamId" in snap) setSelectedTeamId(snap.selectedTeamId ?? null);
    if ("lastSold" in snap) setLastSold(snap.lastSold ?? null);
    // screen is local to each client (viewer/admin navigate independently)
    if (typeof snap.soldStamp === "boolean") setSoldStamp(snap.soldStamp);
    if (typeof snap.auctionPaused === "boolean") setAuctionPaused(snap.auctionPaused);
    if (!spinningRef.current && Number.isFinite(Number(snap.wheelRotation))) {
      rotRef.current = Number(snap.wheelRotation);
      setWheelRotation(Number(snap.wheelRotation));
    }
    if (typeof snap.showEnded === "boolean") setShowEnded(snap.showEnded);
    setTimeout(() => { applyingRemote.current = false; }, 0);
  };

  const runSpinAnimation = ({ startRot, finalRot, duration, winner }) => {
    if (spinReq.current) cancelAnimationFrame(spinReq.current);
    const start = performance.now();
    lastTickRef.current = -1;
    setIsSpinning(true);
    setSoldStamp(false);
    setSelectedTeamId(null);
    setActivePlayerId(null);

    const animate = (now) => {
      const t = clamp((now - start) / Math.max(1, duration), 0, 1);
      const ease = 1 - Math.pow(1 - t, 4);
      const rot = startRot + (finalRot - startRot) * ease;
      rotRef.current = rot;
      setWheelRotation(rot);

      const listLen = Math.max(availRef.current.length, 1);
      const arcNow = (Math.PI * 2) / listLen;
      const pointer = -Math.PI / 2;
      const normalized = ((pointer - rot) % (Math.PI*2) + Math.PI*2) % (Math.PI*2);
      const idx = Math.floor(normalized / arcNow);
      if (idx !== lastTickRef.current) {
        lastTickRef.current = idx;
        sfx("tick");
        const ptr = document.querySelector(".wheel-pointer");
        if (ptr) { ptr.classList.remove("tick"); void ptr.offsetWidth; ptr.classList.add("tick"); }
      }

      if (t < 1) {
        spinReq.current = requestAnimationFrame(animate);
      } else {
        rotRef.current = finalRot;
        setWheelRotation(finalRot);
        setIsSpinning(false);
        if (winner) {
          setActivePlayerId(winner.id);
          setCurrentBid(winner.basePrice ?? defaultBase);
          setSelectedTeamId(null);
          setSoldStamp(false);
          setRevealKey(k => k + 1);
          sfx("reveal");
        }
      }
    };
    spinReq.current = requestAnimationFrame(animate);
  };

  // sync channel (viewer <-> admin on same device/browser origin)
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const bc = new BroadcastChannel("winter-cup-auction");
    bcRef.current = bc;
    bc.onmessage = (ev) => {
      const msg = ev.data || {};
      if (msg.source === clientIdRef.current) return;
      if (msg.type === "STATE_UPDATE" && msg.payload) {
        applySnapshot(msg.payload);
      } else if (msg.type === "SPIN_START" && msg.payload) {
        // viewer/other tabs animate locally in sync
        const pl = msg.payload;
        if (pl.preState) applySnapshot({ ...pl.preState, activePlayerId: null, soldStamp: false });
        runSpinAnimation({
          startRot: Number(pl.startRot) || 0,
          finalRot: Number(pl.finalRot) || 0,
          duration: Number(pl.duration) || 4500,
          winner: pl.winner || null,
        });
      } else if (msg.type === "REQUEST_STATE" && isAdmin) {
        bc.postMessage({ type: "STATE_UPDATE", source: clientIdRef.current, payload: snapshotRef.current });
      } else if (msg.type === "RELOAD") {
        window.location.reload();
      }
    };
    if (isViewer) bc.postMessage({ type: "REQUEST_STATE", source: clientIdRef.current });
    if (isAdmin) bc.postMessage({ type: "STATE_UPDATE", source: clientIdRef.current, payload: snapshotRef.current });
    return () => { bc.close(); bcRef.current = null; };
  }, [mode, isAdmin, isViewer]);

  // cross-tab fallback via localStorage event
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== STORAGE_KEY || !e.newValue) return;
      try {
        const snap = JSON.parse(e.newValue);
        if (snap && typeof snap === "object") applySnapshot(snap);
      } catch {}
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // persist + broadcast (admin/source of truth). Local UI state like screen stays per-client.
  useEffect(() => {
    const snap = getSnapshot();
    if (isAdmin) {
      saveState({ players, teams, defaultBase, defaultBudget, activePlayerId, currentBid, selectedTeamId, lastSold, soundOn, soldStamp, auctionPaused, wheelRotation: rotRef.current, showEnded });
      if (!applyingRemote.current && bcRef.current) {
        bcRef.current.postMessage({ type: "STATE_UPDATE", source: clientIdRef.current, payload: snap });
      }
    }
  }, [players, teams, defaultBase, defaultBudget, activePlayerId, currentBid, selectedTeamId, lastSold, soundOn, soldStamp, auctionPaused, wheelRotation, showEnded, isAdmin]);

  useEffect(() => { setPlayerCountInput(String(players.length)); }, [players.length]);
  useEffect(() => { setTeamCountInput(String(teams.length)); }, [teams.length]);

  const toast = (msg, type="ok") => {
    const id = uid();
    setToasts(t => [...t, { id, msg, type }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 2900);
  };

  const sfx = (t) => { if (soundOn) playTone(t); };

  // keep current bid valid when active player changes
  useEffect(() => {
    if (activePlayer) {
      setCurrentBid(b => Math.max(activePlayer.basePrice, b || activePlayer.basePrice));
    }
  }, [activePlayerId]);

  // reveal animation: deal in then flip to front (works for admin + viewer sync)
  useEffect(() => {
    if (activePlayerId) {
      setCardFlipped(false);
      setSoldAnim(null);
      const t = setTimeout(() => setCardFlipped(true), 260);
      return () => clearTimeout(t);
    } else {
      setCardFlipped(false);
      if (!soldStamp) setSoldAnim(null);
    }
  }, [activePlayerId, revealKey]);

  useEffect(() => {
    if (screen !== "auction" || !activePlayerId || soldStamp) {
      bidTimerRef.current?.stop();
      return;
    }

    const timerStart = setTimeout(() => {
      if (auctionPausedRef.current) return;
      bidTimerRef.current?.start(BID_TIMER_SECONDS);
    }, 0);
    return () => {
      clearTimeout(timerStart);
      bidTimerRef.current?.stop();
    };
  }, [activePlayerId, revealKey, screen, soldStamp]);

  useEffect(() => {
    const previousBid = previousBidRef.current;
    const samePlayer = previousBidPlayerIdRef.current === activePlayerId;
    previousBidRef.current = currentBid;
    previousBidPlayerIdRef.current = activePlayerId;
    if (currentBid > previousBid && samePlayer && screen === "auction" && activePlayerId && !soldStamp) {
      bidTimerRef.current?.addSeconds(BID_EXTENSION_SECONDS);
    }
  }, [currentBid, activePlayerId, screen, soldStamp]);

  // SOLD punch sequence: slam + ink burst + impact shake (card stays visible)
  useEffect(() => {
    if (!soldStamp || !activePlayerId) return;
    setSoldAnim("punch");
    const t1 = setTimeout(() => setSoldAnim("shake"), 120);
    const t2 = setTimeout(() => setSoldAnim("settled"), 520);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [soldStamp, activePlayerId]);

  // auction end detection
  const endedDismissedRef = useRef(false);
  useEffect(() => {
    const allDone = players.length > 0 && availablePlayers.length === 0 && !activePlayerId && !isSpinning;
    if (allDone && !endedDismissedRef.current) {
      const t = setTimeout(() => setShowEnded(true), 500);
      return () => clearTimeout(t);
    }
    if (!allDone) endedDismissedRef.current = false;
  }, [players.length, availablePlayers.length, activePlayerId, isSpinning]);

  // ---------- wheel drawing ----------
  const drawWheel = (rotation = wheelRotation, list = availablePlayers) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const size = 900; // internal resolution
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== size * dpr) { canvas.width = size * dpr; canvas.height = size * dpr; }
    const ctx = canvas.getContext("2d");
    ctx.save();
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,size,size);
    const cx = size/2, cy = size/2, r = size/2 - 18;
    const n = Math.max(list.length, 1);
    const arc = (Math.PI * 2) / n;

    // outer ring
    ctx.beginPath(); ctx.arc(cx,cy,r+8,0,Math.PI*2); ctx.fillStyle="#0A2F2B"; ctx.fill();
    ctx.lineWidth = 8; ctx.strokeStyle="#F2B632"; ctx.stroke();

    for (let i=0;i<n;i++) {
      const a0 = rotation + i*arc;
      const a1 = a0 + arc;
      ctx.beginPath(); ctx.moveTo(cx,cy); ctx.arc(cx,cy,r,a0,a1); ctx.closePath();
      ctx.fillStyle = list.length ? WEDGE_COLORS[i % WEDGE_COLORS.length] : "#12423C";
      ctx.fill();
      ctx.strokeStyle = "rgba(244,246,245,0.12)"; ctx.lineWidth = 2; ctx.stroke();

      if (list.length) {
        const p = list[i];
        const mid = a0 + arc/2;
        ctx.save();
        ctx.translate(cx,cy);
        ctx.rotate(mid);
        ctx.textAlign = "right";
        ctx.fillStyle = "#F4F6F5";
        // adaptive label sizing for large counts
        const fontSize = n > 120 ? 14 : n > 80 ? 16 : n > 50 ? 20 : n > 30 ? 24 : n > 18 ? 30 : 38;
        ctx.font = `700 ${fontSize}px "Source Code Pro", monospace`;
        // For very dense wheels, show every Nth label to keep readable but keep wedges
        const showLabel = n <= 60 ? true : n <= 100 ? (i % 2 === 0) : n <= 160 ? (i % 3 === 0) : (i % 5 === 0);
        if (showLabel) {
          ctx.fillText(String(p.number), r - 24, 6);
        }
        // show tiny dot for hidden ones
        if (!showLabel) {
          ctx.beginPath(); ctx.arc(r-30,0,3,0,Math.PI*2); ctx.fillStyle="rgba(244,246,245,.45)"; ctx.fill();
        }
        ctx.restore();
      } else {
        // empty wheel message
      }
    }

    // center cap
    ctx.beginPath(); ctx.arc(cx,cy,78,0,Math.PI*2); ctx.fillStyle="#072B27"; ctx.fill();
    ctx.lineWidth=6; ctx.strokeStyle="rgba(242,182,50,.55)"; ctx.stroke();

    if (!list.length) {
      ctx.save(); ctx.fillStyle="#B9C9C5"; ctx.font='700 30px "Quicksand", sans-serif'; ctx.textAlign="center";
      ctx.fillText("No players", cx, cy-6); ctx.font='600 20px "Quicksand", sans-serif';
      ctx.fillText("available", cx, cy+24); ctx.restore();
    } else {
      ctx.save(); ctx.fillStyle="#F2B632"; ctx.font='700 36px "Passion One", sans-serif'; ctx.textAlign="center";
      ctx.fillText(String(list.length), cx, cy+2);
      ctx.fillStyle="#F7DFA8"; ctx.font='700 14px "Quicksand", sans-serif';
      ctx.fillText("READY", cx, cy+28);
      ctx.restore();
    }
    ctx.restore();
  };

  useEffect(() => { if (!activePlayerId) drawWheel(wheelRotation, availablePlayers); }, [wheelRotation, availablePlayers.length, players, activePlayerId]);
  useEffect(() => () => {
    if (spinReq.current) cancelAnimationFrame(spinReq.current);
  }, []);

  // ---------- actions ----------
  const resetAuctionRuntime = () => {
    setActivePlayerId(null);
    setSelectedTeamId(null);
    setCurrentBid(defaultBase);
    setSoldStamp(false);
    setCardFlipped(false);
    setSoldAnim(null);
  };

  const applyPlayerCount = () => {
    if (!requireAdmin()) return;
    const count = clamp(parseInt(playerCountInput || "0", 10) || 0, 2, 200);
    let next = [...players];
    const refunds = {};
    let removedActive = false;
    if (count > next.length) {
      let maxNum = next.reduce((m,p)=>Math.max(m, Number(p.number)||0), 0);
      const toAdd = count - next.length;
      for (let i = 0; i < toAdd; i++) {
        const n = maxNum + 1 + i;
        next.push({ id: `p-${uid()}`, number: n, name: `Player #${n}`, role: "All-Rounder", place: "", mobile: "", basePrice: defaultBase, photo: "", status:"available", soldTo:null, soldAmount:0 });
      }
    } else if (count < next.length) {
      const toRemove = next.length - count;
      for (let r=0; r<toRemove; r++) {
        let idx = -1;
        for (let i = next.length-1; i>=0; i--) { if (next[i].status !== "sold") { idx = i; break; } }
        if (idx === -1) idx = next.length-1;
        const p = next[idx];
        if (p.status === "sold" && p.soldTo) refunds[p.soldTo] = (refunds[p.soldTo] || 0) + p.soldAmount;
        if (p.id === activePlayerId) removedActive = true;
        next.splice(idx,1);
      }
    }
    // keep numbers stable; only fill missing/invalid numbers
    const used = new Set();
    let nextNum = next.reduce((m,p)=> {
      const number = Number(p.number);
      return Number.isSafeInteger(number) ? Math.max(m, number) : m;
    }, 0) + 1;
    next = next.map((p) => {
      let n = Number(p.number);
      if (!Number.isSafeInteger(n) || n <= 0 || used.has(n)) {
        while (used.has(nextNum)) nextNum += 1;
        n = nextNum++;
      }
      used.add(n);
      return { ...p, number: n };
    });
    if (Object.keys(refunds).length) setTeams(ts => ts.map(t => refunds[t.id] ? { ...t, balance: Math.min(t.budget, t.balance + refunds[t.id]) } : t));
    if (removedActive) resetAuctionRuntime();
    setPlayers(next);
    toast(`Player count set to ${count}`);
  };

  const applyTeamCount = () => {
    if (!requireAdmin()) return;
    const count = clamp(parseInt(teamCountInput || "0", 10) || 0, 2, 24);
    setTeams(prev => {
      let next = [...prev];
      if (count > next.length) {
        for (let i = next.length; i < count; i++) {
          next.push({ id:`t-${uid()}`, name:`Team ${i+1}`, budget: defaultBudget, balance: defaultBudget, logo:"", color:"#F2B632" });
        }
      } else if (count < next.length) {
        // remove teams from end that have no players; if they do, block
        const removable = [...next].reverse().filter(t => !players.some(p => p.soldTo === t.id));
        const need = next.length - count;
        if (removable.length < need) { toast("Can't remove teams that already bought players. Reassign/reset first.", "err"); return prev; }
        const removeIds = new Set(removable.slice(0, need).map(t=>t.id));
        next = next.filter(t => !removeIds.has(t.id));
        if (selectedTeamId && removeIds.has(selectedTeamId)) setSelectedTeamId(null);
      }
      return next;
    });
    toast(`Team count set to ${count}`);
  };

  const applyBudgetToAll = () => {
    if (!requireAdmin()) return;
    const val = clamp(parseInt(budgetInput || "0",10)||0, 100, 10000000);
    setDefaultBudget(val);
    setTeams(prev => prev.map(t => {
      const spent = players.filter(p => p.status==="sold" && p.soldTo===t.id).reduce((s,p)=>s+p.soldAmount,0);
      const budget = val;
      return { ...t, budget, balance: Math.max(0, budget - spent) };
    }));
    toast(`Team budget set to ${money(val)} pts for all teams`);
  };

  const applyBaseToAll = () => {
    if (!requireAdmin()) return;
    const val = clamp(parseInt(baseInput || "0",10)||0, 0, 10000000);
    setDefaultBase(val);
    setPlayers(prev => prev.map(p => (p.status === "available" ? {...p, basePrice: val} : p)));
    if (activePlayer && activePlayer.status !== "sold") setCurrentBid(c => Math.max(val, c));
    toast(`Base value set to ${money(val)} pts for available players`);
  };

  const updatePlayer = (id, patch) => { if (!isAdmin) return; setPlayers(prev => prev.map(p => p.id === id ? {...p, ...patch} : p)); };
  const updatePlayerNumber = (id, value) => {
    const number = Number(value);
    const player = players.find(p => p.id === id);
    const clearDraft = () => setPlayerNumberDrafts(prev => {
      const next = { ...prev };
      delete next[id];
      return next;
    });

    if (!player || !Number.isSafeInteger(number) || number < 1) {
      toast("Wheel number must be a positive whole number.", "err");
      clearDraft();
      return;
    }
    if (players.some(p => p.id !== id && p.number === number)) {
      toast(`Wheel number ${number} is already assigned.`, "err");
      clearDraft();
      return;
    }

    updatePlayer(id, { number });
    clearDraft();
  };
  const updateTeam = (id, patch) => { if (!isAdmin) return; setTeams(prev => prev.map(t => t.id === id ? {...t, ...patch} : t)); };

  const photoUrlForNumber = (number) => apiUrl(`/api/players/${encodeURIComponent(number)}/photo?v=${Date.now()}`);

  const refreshPhotoMap = async () => {
    try {
      const res = await fetch(apiUrl("/api/players/photos"), { cache: "no-store" });
      if (!res.ok) return;
      const map = await res.json();
      if (!map || typeof map !== "object") return;
      setPlayers(prev => prev.map(p => {
        const url = map[p.number];
        if (!url) {
          if (typeof p.photo === "string" && p.photo.includes("/api/players/")) {
            return { ...p, photo: "" };
          }
          return p;
        }
        const absolute = /^https?:\/\//i.test(url) ? url : apiUrl(url);
        return { ...p, photo: `${absolute}?v=${Date.now()}` };
      }));
    } catch {
      // server may be offline; local preview still works
    }
  };

  useEffect(() => { refreshPhotoMap(); }, []);

  const handlePhoto = async (playerId, file, { quiet = false } = {}) => {
    if (!requireAdmin()) return;
    if (!file) return;
    if (!file.type.startsWith("image/")) { if (!quiet) toast("Choose an image file.", "err"); return "failed"; }
    if (file.size > 3 * 1024 * 1024) { if (!quiet) toast("Image too large (max 3MB).", "err"); return "failed"; }
    const player = players.find(p => p.id === playerId);
    if (!player) return;

    // local preview immediately
    let local = "";
    try {
      local = await fileToDataUrl(file);
      updatePlayer(playerId, { photo: local });
    } catch {
      if (!quiet) toast("Could not read the selected photo.", "err");
    }

    // persist to MongoDB via API (linked by player number)
    try {
      const fd = new FormData();
      fd.append("photo", file);
      fd.append("name", player.name || "");
      const res = await fetch(apiUrl(`/api/players/${encodeURIComponent(player.number)}/photo`), { method: "POST", body: fd });
      if (!res.ok) throw new Error(await res.text() || "Upload failed");
      updatePlayer(playerId, { photo: photoUrlForNumber(player.number) });
      if (!quiet) toast(`Photo linked to #${player.number}`);
      return "uploaded";
    } catch {
      if (!quiet) toast("Saved locally, but DB upload failed (check server/Mongo).", "err");
      return local ? "local" : "failed";
    }
  };

  const uploadPhotosByNumber = async (files) => {
    if (!requireAdmin()) return;
    const list = Array.from(files || []);
    if (!list.length) return;
    const playerByNumber = new Map(players.map(player => [Number(player.number), player]));
    const usedNumbers = new Set();
    const skipped = [];
    let uploaded = 0;
    let localOnly = 0;

    for (const file of list) {
      const numberMatch = String(file.name).match(/^(\d+)/);
      const number = numberMatch ? Number(numberMatch[1]) : NaN;
      if (!Number.isSafeInteger(number) || number <= 0 || usedNumbers.has(number)) {
        skipped.push(file.name);
        continue;
      }
      usedNumbers.add(number);

      try {
        const fd = new FormData();
        fd.append("photo", file);
        fd.append("name", playerByNumber.get(number)?.name || "");
        const res = await fetch(apiUrl(`/api/players/${number}/photo`), { method: "POST", body: fd });
        if (!res.ok) throw new Error("upload failed");
        uploaded += 1;
      } catch {
        const player = playerByNumber.get(number);
        if (player) {
          try {
            const local = await fileToDataUrl(file);
            updatePlayer(player.id, { photo: local });
            localOnly += 1;
          } catch {
            skipped.push(file.name);
          }
        } else {
          skipped.push(file.name);
        }
      }
    }

    await refreshPhotoMap();
    if (uploaded > 0) toast(`Uploaded ${uploaded} photo(s) to their wheel numbers.`);
    if (localOnly > 0) toast(`${localOnly} photo(s) are saved in this browser only; server upload failed.`, "err");
    if (skipped.length > 0) {
      toast(`${skipped.length} photo file(s) skipped. Name each file with its wheel number (e.g. 12.jpg).`, "err");
    }
  };

  const removePlayerPhoto = async (playerId) => {
    if (!requireAdmin()) return;
    const player = players.find(p => p.id === playerId);
    if (!player?.photo) return;

    if (player.photo.includes("/api/players/")) {
      try {
        const res = await fetch(apiUrl(`/api/players/${encodeURIComponent(player.number)}/photo`), { method: "DELETE" });
        if (!res.ok) throw new Error("Photo delete request failed");
      } catch {
        toast("Could not remove the stored photo. Check the server connection.", "err");
        return;
      }
    }

    updatePlayer(playerId, { photo: "" });
    toast(`Photo removed from #${player.number}`);
  };

  const handleTeamLogo = async (teamId, file) => {
    if (!requireAdmin()) return;
    if (!file) return;
    if (file.size > 2.5 * 1024 * 1024) { toast("Logo too large (max 2.5MB).", "err"); return; }
    const dataUrl = await fileToDataUrl(file);
    updateTeam(teamId, { logo: dataUrl });
    toast("Team logo added");
  };

  const [printTeamId, setPrintTeamId] = useState(null);
  const printTeamSquad = (teamId) => {
    setPrintTeamId(teamId);
    setScreen("teams");
    setTimeout(() => {
      window.print();
      setTimeout(() => setPrintTeamId(null), 250);
    }, 250);
  };

  const [bulkText, setBulkText] = useState("");

  const ROLE_RULES = [
    { test: /all[\s-]?round/i, role: "All-Rounder" },
    { test: /wicket|keeper|\bwk\b/i, role: "Wicket-Keeper" },
    { test: /bowl/i, role: "Bowler" },
    { test: /bats?man|batter|batting/i, role: "Batsman" },
  ];

  const normalizeRole = (value) => {
    const s = String(value ?? "").trim();
    if (!s || /^[-—–]+$/.test(s)) return "";
    const hit = ROLE_RULES.find(r => r.test.test(s));
    return hit ? hit.role : "";
  };

  const looksLikeMobile = (value) => {
    const digits = String(value ?? "").replace(/\D/g, "");
    return digits.length >= 10 && digits.length <= 13;
  };

  const parseBaseToken = (value) => {
    const cleaned = String(value ?? "").replace(/[, ]/g, "");
    if (!/^\d+$/.test(cleaned) || cleaned.length > 7) return null;
    return Number(cleaned);
  };

  const tokenizePlayerLine = (line) => {
    if (line.includes("\t")) return line.split("\t").map(s => s.trim());
    if (line.includes(",")) return line.split(",").map(s => s.trim());
    if (/ {2,}/.test(line)) return line.split(/ {2,}/).map(s => s.trim());
    return [line.trim()];
  };

  // Flexible parser: accepts tab/comma/double-space columns and figures out
  // which column is the wheel number, name, role, mobile and base price.
  // Example rows that all work:
  //   12  Virat Sharma  Batsman  1000  9876543210
  //   12, Virat Sharma, Batsman, 1000, 9876543210
  //   12  Nikhil Krishnan  Neendoor  9916066863  All-Rounder
  const parseBulkPlayers = (text) => {
    return String(text || "")
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(Boolean)
      .filter((line) => !(/\bname\b/i.test(line) && !/\d/.test(line) && /\b(mobile|phone|role|place|number|sl|no)\b/i.test(line)))
      .map((line) => {
        let fields = tokenizePlayerLine(line);
        let num;

        if (fields.length > 1 && /^\d{1,4}$/.test(fields[0])) {
          num = parseInt(fields[0], 10);
          fields = fields.slice(1);
        } else if (fields.length === 1) {
          const m = line.match(/^(\d{1,4})\s+(.+)$/);
          if (m) { num = parseInt(m[1], 10); fields = [m[2]]; }
        }

        let role = "";
        let mobile = "";
        let basePrice = null;
        const leftovers = [];

        fields.forEach((field) => {
          const f = String(field ?? "").trim();
          if (!f || /^[-—–]+$/.test(f)) return;
          if (!role) {
            const r = normalizeRole(f);
            if (r) { role = r; return; }
          }
          if (!mobile && looksLikeMobile(f)) { mobile = f; return; }
          if (basePrice === null) {
            const b = parseBaseToken(f);
            if (b !== null) { basePrice = b; return; }
          }
          leftovers.push(f);
        });

        return {
          num,
          name: leftovers[0] || (num ? `Player #${num}` : ""),
          place: leftovers.slice(1).join(" "),
          role,
          mobile,
          basePrice: basePrice === null ? defaultBase : Math.max(0, basePrice),
        };
      })
      .filter(r => r.name || Number.isSafeInteger(r.num));
  };

  // Merge-by-wheel-number import: updates existing players in place (keeping
  // their photo and sold status) and only appends rows with new numbers.
  const bulkAddPlayers = () => {
    if (!requireAdmin()) return false;
    const rows = parseBulkPlayers(bulkText);
    if (!rows.length) { toast("Paste at least one player line.", "err"); return false; }

    const numberedRows = new Map();
    const unnumberedRows = [];
    rows.forEach((r) => {
      if (Number.isSafeInteger(r.num) && r.num > 0 && !numberedRows.has(r.num)) numberedRows.set(r.num, r);
      else unnumberedRows.push(r);
    });

    let updatedCount = 0;
    const next = players.map((p) => {
      const row = numberedRows.get(Number(p.number));
      if (!row) return p;
      numberedRows.delete(Number(p.number));
      updatedCount += 1;
      return {
        ...p,
        name: row.name || p.name,
        place: row.place || p.place,
        role: row.role || p.role,
        mobile: row.mobile || p.mobile,
        basePrice: Number.isFinite(row.basePrice) ? row.basePrice : p.basePrice,
      };
    });

    const used = new Set(next.map(p => Number(p.number)).filter(n => Number.isSafeInteger(n)));
    let nextNum = next.reduce((m, p) => Math.max(m, Number(p.number) || 0), 0) + 1;
    let addedCount = 0;
    let reassignedCount = 0;

    [...numberedRows.values(), ...unnumberedRows].forEach((r) => {
      let n = Number(r.num);
      if (!Number.isSafeInteger(n) || n <= 0 || used.has(n)) {
        if (Number.isSafeInteger(n) && n > 0) reassignedCount += 1;
        while (used.has(nextNum)) nextNum += 1;
        n = nextNum++;
      }
      used.add(n);
      next.push({
        id: `p-${uid()}`,
        number: n,
        name: r.name || `Player #${n}`,
        role: r.role || "All-Rounder",
        place: r.place || "",
        mobile: r.mobile || "",
        basePrice: Number.isFinite(r.basePrice) ? r.basePrice : defaultBase,
        photo: "",
        status: "available",
        soldTo: null,
        soldAmount: 0,
      });
      addedCount += 1;
    });

    setPlayers(next);
    setBulkText("");
    if (updatedCount) toast(`Updated ${updatedCount} player(s) by wheel number (photos kept).`);
    if (addedCount) toast(`Added ${addedCount} new player(s).`);
    if (!updatedCount && !addedCount) toast("No player rows found.", "err");
    if (reassignedCount) toast(`${reassignedCount} duplicate/unknown wheel number(s) were reassigned.`, "err");
    setTimeout(() => { refreshPhotoMap(); }, 0);
    return true;
  };

  // Full replacement. Photos are preserved by wheel number (server + local),
  // so you can paste the corrected list without losing uploaded photos.
  const bulkReplacePlayers = () => {
    if (!requireAdmin()) return false;
    const rows = parseBulkPlayers(bulkText);
    if (!rows.length) { toast("Paste at least one player line.", "err"); return false; }
    if (players.some(p => p.status === "sold")) {
      if (!confirm("This will replace the player list (and clear sales/assignments). Photos are kept by wheel number. Continue?")) return false;
    }

    const localPhotoByNumber = new Map();
    players.forEach((p) => {
      const n = Number(p.number);
      if (Number.isSafeInteger(n) && n > 0 && p.photo) localPhotoByNumber.set(n, p.photo);
    });

    const used = new Set();
    let reassignedCount = 0;
    const staged = rows.map((r) => {
      const n = Number(r.num);
      if (!Number.isSafeInteger(n) || n <= 0 || used.has(n)) {
        if (Number.isSafeInteger(n) && n > 0) reassignedCount += 1;
        return { ...r, number: null };
      }
      used.add(n);
      return { ...r, number: n };
    });

    let nextNum = staged.reduce((m, r) => Math.max(m, Number(r.number) || 0), 0) + 1;
    const finalPlayers = staged.map((r) => {
      let n = r.number;
      if (!n) {
        while (used.has(nextNum)) nextNum += 1;
        n = nextNum++;
        used.add(n);
      }
      return {
        id: `p-${uid()}`,
        number: n,
        name: r.name || `Player #${n}`,
        role: r.role || "All-Rounder",
        place: r.place || "",
        mobile: r.mobile || "",
        basePrice: Number.isFinite(r.basePrice) ? r.basePrice : defaultBase,
        photo: localPhotoByNumber.get(n) || "",
        status: "available",
        soldTo: null,
        soldAmount: 0,
      };
    });

    setTeams(prev => prev.map(t => ({ ...t, balance: t.budget })));
    resetAuctionRuntime();
    setLastSold(null);
    setPlayers(finalPlayers);
    setBulkText("");
    toast(`Replaced player list with ${finalPlayers.length} player(s). Photos kept by wheel number.`);
    if (reassignedCount) toast(`${reassignedCount} duplicate/unknown wheel number(s) were reassigned.`, "err");
    setTimeout(() => { refreshPhotoMap(); }, 0);
    return true;
  };

  const addSinglePlayer = () => {
    if (!requireAdmin()) return;
    const maxNum = players.reduce((m,p)=>Math.max(m, Number(p.number)||0), 0);
    const n = maxNum + 1;
    setPlayers(prev => [...prev, { id:`p-${uid()}`, number:n, name:`Player #${n}`, role:"All-Rounder", place:"", mobile:"", basePrice:defaultBase, photo:"", status:"available", soldTo:null, soldAmount:0 }]);
  };

  const removeLastAvailable = () => {
    if (!requireAdmin()) return;
    const idxFromEnd = [...players].reverse().findIndex(p => p.status !== "sold");
    if (idxFromEnd === -1) { toast("No removable (unsold/available) players.", "err"); return; }
    const idx = players.length - 1 - idxFromEnd;
    const p = players[idx];
    if (p.id === activePlayerId) resetAuctionRuntime();
    setPlayers(prev => prev.filter((_,i)=>i!==idx));
  };
  // ---------- spin (legacy unused; real impl is spinRef below) ----------
  // ---------- spin ----------

  // ---------- bidding ----------
  const bumpBid = (amount) => {
    if (!requireAdmin()) return;
    if (!activePlayer || soldStamp) return;
    const maxAffordable = Math.max(0, ...teams.map(t => t.balance));
    setCurrentBid(prev => {
      const next = prev + amount;
      if (next > maxAffordable) { toast("No team has enough balance for that bid.", "err"); return prev; }
      return next;
    });
    setBidBumpKey(k=>k+1);
    sfx("tick");
  };
  const setBidManual = (val) => {
    if (!requireAdmin()) return;
    if (!activePlayer || soldStamp) return;
    const n = clamp(parseInt(val||"0",10)||0, 0, 100000000);
    setCurrentBid(n);
  };

  const canSellTo = (team) => team && currentBid >= (activePlayer?.basePrice ?? 0) && team.balance >= currentBid;

  const markSold = () => {
    if (!requireAdmin()) return;
    if (!activePlayer) return;
    if (soldStampRef.current) return;
    if (!selectedTeam) { toast("Select a team first.", "err"); return; }
    if (currentBid < activePlayer.basePrice) { toast("Bid is below base value.", "err"); return; }
    if (selectedTeam.balance < currentBid) { toast(`${selectedTeam.name} doesn't have enough balance.`, "err"); return; }

    // deduct points from team, assign player
    soldStampRef.current = true;
    setTeams(prev => prev.map(t => t.id === selectedTeam.id ? { ...t, balance: t.balance - currentBid } : t));
    setPlayers(prev => prev.map(p => p.id === activePlayer.id ? { ...p, status:"sold", soldTo: selectedTeam.id, soldAmount: currentBid } : p));
    setLastSold({ playerId: activePlayer.id, name: activePlayer.name, number: activePlayer.number, amount: currentBid, teamId: selectedTeam.id, teamName: selectedTeam.name, photo: activePlayer.photo });
    setSoldStamp(true);
    setJustSoldId(activePlayer.id);
    setFlashTeamId(selectedTeam.id);
    setDropTeamId(selectedTeam.id);
    setConfettiOn(true);
    sfx("sold");
    toast(`${activePlayer.name} SOLD to ${selectedTeam.name} for ${money(currentBid)} pts`);
    scheduleNextSpin();
    // punch then tuck is driven by soldStamp effect; clear card after animation
    setTimeout(()=>setConfettiOn(false), 1800);
    setTimeout(()=>setFlashTeamId(null), 1000);
    setTimeout(()=>setDropTeamId(null), 700);
    setTimeout(()=>setJustSoldId(null), 900);
  };

  const markUnsold = () => {
    if (!requireAdmin()) return;
    if (!activePlayer) return;
    setPlayers(prev => prev.map(p => p.id === activePlayer.id ? { ...p, status:"unsold", soldTo:null, soldAmount:0 } : p));
    setJustUnsoldId(activePlayer.id);
    sfx("unsold");
    toast(`${activePlayer.name} moved to Unsold`, "err");
    resetAuctionRuntime();
    scheduleNextSpin();
    setTimeout(()=>setJustUnsoldId(null), 800);
  };

  const nextAfterSold = () => {
    if (!requireAdmin()) return;
    resetAuctionRuntime();
    // auto-spin for flow
    setTimeout(() => {
      // trigger spin if there are players; use latest state via ref-like check
      setIsSpinning(sp => { if (!sp) setTimeout(()=>document.getElementById("spin-trigger")?.click(), 0); return sp; });
    }, 150);
  };

  const requeueUnsold = () => {
    if (!requireAdmin()) return;
    const count = unsoldPlayers.length;
    if (!count) { toast("No unsold players to re-queue.", "err"); return; }
    setPlayers(prev => prev.map(p => p.status === "unsold" ? { ...p, status:"available", soldTo:null, soldAmount:0 } : p));
    toast(`${count} unsold player(s) re-queued to wheel`);
  };

  const requeueOne = (id) => {
    if (!requireAdmin()) return;
    setPlayers(prev => prev.map(p => p.id === id ? { ...p, status:"available", soldTo:null, soldAmount:0 } : p));
    toast("Player moved back to wheel");
  };

  const undoLastSale = () => {
    if (!requireAdmin()) return;
    if (!lastSold) { toast("No sale to undo.", "err"); return; }
    clearNextSpinSchedule();
    const { playerId, amount, teamId } = lastSold;
    setPlayers(prev => prev.map(p => p.id === playerId ? { ...p, status:"available", soldTo:null, soldAmount:0 } : p));
    setTeams(prev => prev.map(t => t.id === teamId ? { ...t, balance: t.balance + amount } : t));
    setLastSold(null);
    setSoldStamp(false);
    setActivePlayerId(playerId);
    setCurrentBid(amount);
    toast("Last sale undone");
  };

  const resetAll = async () => {
    if (!requireAdmin()) return;
    if (!confirm("Reset everything (players, teams, sales, and stored photos)?")) return;
    clearNextSpinSchedule();
    if (spinReq.current) { cancelAnimationFrame(spinReq.current); spinReq.current = null; }
    setIsSpinning(false);
    const ps = seedPlayers(12);
    const ts = seedTeams(8, DEFAULT_PURSE);
    setPlayers(ps); setTeams(ts);
    setDefaultBase(DEFAULT_BASE); setDefaultBudget(DEFAULT_PURSE);
    setPlayerCountInput("12"); setTeamCountInput("8"); setBudgetInput(String(DEFAULT_PURSE)); setBaseInput(String(DEFAULT_BASE));
    setAuctionPaused(false);
    activeRef.current = null;
    soldStampRef.current = false;
    spinningRef.current = false;
    resetAuctionRuntime(); setLastSold(null); setWheelRotation(0); setShowEnded(false);
    try { localStorage.removeItem(STORAGE_KEY); } catch {}
    let photosCleared = true;
    try {
      const res = await fetch(apiUrl("/api/players/photos"), { method: "DELETE" });
      photosCleared = res.ok;
    } catch {
      photosCleared = false;
    }
    try { bcRef.current?.postMessage({ type: "RELOAD", source: clientIdRef.current }); } catch {}
    if (!photosCleared) toast("Local auction reset, but Mongo photo cleanup failed. Check server connection.", "err");
    window.location.reload();
  };

  const exportCSV = () => {
    const rows = [["Number","Name","Location","Role","Mobile","Base","Status","Team","Sold Amount"]];
    players.forEach(p => {
      const t = teams.find(x=>x.id===p.soldTo);
      rows.push([p.number, p.name, p.place || "", p.role, p.mobile || "", p.basePrice, p.status, t?.name || "", p.soldAmount || ""]);
    });
    const csv = rows.map(r => r.map(v => `"${String(v??"").replace(/"/g,'""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], {type:"text/csv"});
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "winter-cup-2026-auction.csv";     a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 0);
  };
  // sync refs for spin animation (avoid stale closures)
  useEffect(()=>{ rotRef.current = wheelRotation; }, [wheelRotation]);
  useEffect(()=>{ availRef.current = availablePlayers; }, [availablePlayers]);
  useEffect(()=>{ spinningRef.current = isSpinning; }, [isSpinning]);
  useEffect(()=>{ activeRef.current = activePlayer; }, [activePlayer]);
  useEffect(()=>{ soldStampRef.current = soldStamp; }, [soldStamp]);
  useEffect(()=>{ auctionPausedRef.current = auctionPaused; }, [auctionPaused]);

  // freeze / resume the bid countdown when the auction is paused
  useEffect(() => {
    const timer = bidTimerRef.current;
    if (!timer) return;
    if (auctionPaused) timer.pause();
    else timer.resume();
  }, [auctionPaused]);

  // patch spin to use refs
  const spinRef = useRef(null);
  spinRef.current = () => {
    if (auctionPausedRef.current) { toast("Auction is paused. Resume to continue.", "err"); return; }
    if (spinningRef.current) return;
    if (activeRef.current && !soldStampRef.current) { toast("Finish current player (Sold/Unsold) before spinning.", "err"); return; }
    const list = availRef.current;
    if (list.length === 0) { toast("No available players left.", "err"); setShowEnded(true); return; }

    const n = list.length;
    const winnerIndex = Math.floor(Math.random() * n);
    const winner = list[winnerIndex];
    const arc = (Math.PI * 2) / n;
    const current = rotRef.current;
    const pointer = -Math.PI / 2;
    const targetBase = pointer - (winnerIndex * arc + arc/2);
    const extraSpins = (6 + Math.floor(Math.random() * 3)) * Math.PI * 2;
    let delta = targetBase - current;
    delta = ((delta % (Math.PI*2)) + Math.PI*2) % (Math.PI*2);
    const final = current + extraSpins + delta;
    const duration = 4200 + Math.random()*800;
    const startRot = current;

    // broadcast spin so viewers animate in same moment
    if (bcRef.current) {
      bcRef.current.postMessage({
        type: "SPIN_START",
        source: clientIdRef.current,
        payload: {
          startRot,
          finalRot: final,
          duration,
          winner,
          preState: { ...snapshotRef.current, activePlayerId: null, soldStamp: false, isSpinning: true }
        }
      });
    }
    runSpinAnimation({ startRot, finalRot: final, duration, winner });
  };

  const clearNextSpinSchedule = () => {};

  const toggleAuctionPause = () => {
    if (!requireAdmin()) return;
    if (auctionPaused) {
      setAuctionPaused(false);
      toast("Auction resumed");
    } else {
      setAuctionPaused(true);
      toast("Auction paused");
    }
  };

  const scheduleNextSpin = () => {
    clearNextSpinSchedule();
  };

  const requireAdmin = () => {
    if (!isAdmin) { toast("Viewer mode is read-only", "err"); return false; }
    return true;
  };

  const doSpin = () => {
    if (!requireAdmin()) return;
    clearNextSpinSchedule();
    spinRef.current();
  };

  // when selected team can't afford current bid, deselect
  useEffect(() => {
    if (selectedTeamId) {
      const t = teams.find(x=>x.id===selectedTeamId);
      if (!t || t.balance < currentBid) setSelectedTeamId(null);
    }
  }, [currentBid, teams, selectedTeamId]);

  const navigateViewerScreen = (nextScreen) => {
    const url = new URL(window.location.href);
    if (nextScreen === "landing") url.searchParams.delete("page");
    else url.searchParams.set("page", nextScreen);
    const nextUrl = `${url.pathname}${url.search}${url.hash}`;
    if (nextUrl !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.pushState({ screen: nextScreen }, "", nextUrl);
    }
    setScreen(nextScreen);
  };
  const startAuction = () => {
    if (isViewer) navigateViewerScreen("auction");
    else setScreen("auction");
    window.scrollTo({top:0, behavior:"smooth"});
  };
  const goSetup = () => { if (isSpinning) return; setScreen("setup"); };
  const goTeams = () => {
    if (isSpinning) return;
    if (isViewer) navigateViewerScreen("teams");
    else setScreen("teams");
  };

  const goHome = () => {
    if (/\/admin\/?$/i.test(window.location.pathname)) {
      window.history.replaceState({}, "", window.location.pathname.replace(/\/admin\/?$/i, "/") || "/");
    } else if (isViewer) {
      navigateViewerScreen("landing");
    }
    setLoginError("");
    setMode("viewer");
    setScreen("landing");
  };
  const submitAdminLogin = (e) => {
    e?.preventDefault?.();
    const emailOk = adminEmailInput.trim().toLowerCase() === ADMIN_EMAIL.toLowerCase();
    const pinOk = adminPinInput.trim() === ADMIN_PIN;
    if (emailOk && pinOk) {
      sessionStorage.setItem("wc_admin_authed", "1");
      setAdminAuthed(true);
      setLoginError("");
      window.history.replaceState({}, "", "/admin");
      setMode("admin");
      setScreen("setup");
      setAdminPinInput("");
      setAdminEmailInput("");
    } else {
      setLoginError("Incorrect admin email or PIN.");
    }
  };
  const logoutAdmin = () => {
    clearNextSpinSchedule();
    sessionStorage.removeItem("wc_admin_authed");
    setAdminAuthed(false);
    setAdminPinInput("");
    setAdminEmailInput("");
    setLoginError("");
    window.history.replaceState({}, "", "/?page=auction");
    setMode("viewer");
    setScreen("auction");
  };

  const soldCount = soldPlayers.length;
  const totalSpent = soldPlayers.reduce((s,p)=>s+p.soldAmount,0);

  const fmt = (n) => money(n);

  // ---------- render helpers ----------
  const TeamBalancesModal = ({ onClose, title="Team Point Balances" }) => (
    <div className="modal-backdrop" onClick={(e)=>{ if(e.target===e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true">
        <div className="modal-head">
          <div>
            <div className="modal-kicker"><i className="fa-solid fa-coins"></i> Live Balance Overview</div>
            <h2 className="modal-title">{title.split(" ").slice(0,2).join(" ")} <span>{title.split(" ").slice(2).join(" ") || "Balances"}</span></h2>
            <p className="panel-sub" style={{marginTop:10}}>Check remaining points for every team during the break. Sold players and spent points are updated live.</p>
          </div>
          <button className="icon-btn no-print" onClick={onClose} aria-label="Close"><i className="fa-solid fa-xmark"></i></button>
        </div>
        <div className="grid-2-eq">
          <div className="panel panel-pad" style={{background:"rgba(7,43,39,.35)"}}>
            <h3 className="panel-title" style={{fontSize:22, marginBottom:14}}><span className="accent">Point</span> Balance Left</h3>
            {teams.map((t, i) => {
              const spent = t.budget - t.balance;
              const pct = t.budget > 0 ? (t.balance / t.budget) * 100 : 0;
              return (
                <div className="balance-row" key={t.id}>
                  <div className="balance-rank">{String(i+1).padStart(2,"0")}</div>
                  <div className="balance-name">
                    <strong>{t.name}</strong>
                    <span>{players.filter(p=>p.soldTo===t.id).length} players • spent {fmt(spent)}</span>
                    <div className="bar" style={{marginTop:8}}><div className={`bar-fill ${pct < 25 ? "low":""}`} style={{width:`${pct}%`}}></div></div>
                  </div>
                  <div className="balance-amt">{fmt(t.balance)}</div>
                </div>
              );
            })}
          </div>
          <div className="panel panel-pad" style={{background:"rgba(7,43,39,.35)"}}>
            <h3 className="panel-title" style={{fontSize:22, marginBottom:14}}><span className="accent">Quick</span> Summary</h3>
            <div className="stack">
              <div className="stat"><div className="stat-k">Players Sold</div><div className="stat-v">{soldCount} / {players.length}</div></div>
              <div className="stat"><div className="stat-k">Total Points Spent</div><div className="stat-v">{fmt(totalSpent)}</div></div>
              <div className="stat"><div className="stat-k">Remaining In Pool</div><div className="stat-v off">{availablePlayers.length}</div></div>
              <div className="stat"><div className="stat-k">Unsold (Re-queue)</div><div className="stat-v off">{unsoldPlayers.length}</div></div>
            </div>
          </div>
        </div>
        <div className="row mt-16 no-print" style={{justifyContent:"flex-end"}}>
          <button className="btn btn-ghost" onClick={exportCSV}><i className="fa-solid fa-file-csv"></i> Export CSV</button>
          <button className="btn btn-primary" onClick={()=>window.print()}><i className="fa-solid fa-print"></i> Print / Save PDF</button>
        </div>
      </div>
    </div>
  );
  // fix nextAfterSold to use ref-based spin
  const nextSpin = () => {
    if (!requireAdmin()) return;
    clearNextSpinSchedule();
    // clear refs immediately so spin guard doesn't see stale active player
    activeRef.current = null;
    soldStampRef.current = false;
    setActivePlayerId(null);
    setSelectedTeamId(null);
    setSoldStamp(false);
    setTimeout(() => {
      if (availRef.current.length > 0) spinRef.current();
      else setShowEnded(true);
    }, 300);
  };

  const soldStampPlayer = soldStamp ? activePlayer : null;
  const canSpin = !auctionPaused && !isSpinning && (!activePlayer || soldStamp) && availablePlayers.length > 0;

  // ---------- UI ----------
  if (isViewer && screen === "landing") {
    return (
      <main className="landing-page">
        <section className="landing-stage" aria-label="Winter Cup 2026 auction landing">
          <div className="landing-content">
            <div className="landing-season"><i className="fa-solid fa-snowflake"></i> Season Draft · {teams.length} Teams</div>
            <h1>Select Your<br />Tournament Stage</h1>
            <p className="landing-lead">Launch the live player pool and number picker wheel or review upcoming Winter Cup fixtures.</p>

            <button className="draft-card" onClick={startAuction}>
              <span>
                <small>Enter Draft Room</small>
                <strong>Winter Cup 2026</strong>
                <em>{players.length} Players · {teams.length} Teams · {fmt(defaultBudget)} pts cap</em>
              </span>
              <i className="fa-solid fa-arrow-right" aria-hidden="true"></i>
            </button>

            <button className="tournament-card" onClick={goTeams}>
              <span>
                <small>Tournament Calendar</small>
                <strong>Upcoming Events</strong>
                <em>Fixtures, Qualifiers &amp; Finals</em>
              </span>
              <i className="fa-solid fa-calendar-days" aria-hidden="true"></i>
            </button>
          </div>
        </section>

      </main>
    );
  }

  return (
    <div className={`app ${printTeamId ? "print-single-team" : ""} ${screen === "auction" ? "auction-screen" : ""}`}>
      <div className="topbar no-print">
        <div className="brand">
          <div className="brand-mark"><img src={wc2026Logo} alt="Winter Cup 2026" /></div>
          <div>
            <span className="brand-kicker">{isViewer ? "Live Auction Viewer" : "Admin Control Panel"}</span>
            <h1 className="brand-title">Winter Cup <span>2026</span></h1>
          </div>
        </div>
        <div className="top-actions">
          <div className={`mode-pill ${isAdmin ? "admin" : "viewer"}`}>
            <i className={`fa-solid ${isAdmin ? "fa-shield-halved" : "fa-tower-broadcast"}`}></i>
            {isAdmin ? "ADMIN" : "LIVE"}
          </div>
          <div className="pill" title="Players remaining in wheel">
            <i className="fa-solid fa-circle-dot" style={{color:"var(--amber)"}}></i>
            Pool <strong>{availablePlayers.length}</strong>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={() => setShowBalances(true)}>
            <i className="fa-solid fa-wallet"></i> Team Balances
          </button>
          {isAdmin && <a className="btn btn-ghost btn-sm" href="/" target="_blank" rel="noreferrer"><i className="fa-solid fa-tv"></i> Open Viewer</a>}
          <button className="icon-btn" onClick={() => setSoundOn(s=>!s)} title={soundOn?"Mute sounds":"Enable sounds"}>
            <i className={`fa-solid ${soundOn ? "fa-volume-high" : "fa-volume-xmark"}`}></i>
          </button>
          {isAdmin ? (
            <button className="btn btn-ghost btn-sm" onClick={logoutAdmin}>
              <i className="fa-solid fa-right-from-bracket"></i> Logout
            </button>
          ) : isViewer ? (
            <a className="btn btn-ghost btn-sm" href="/admin" onClick={(e)=>{ e.preventDefault(); window.history.replaceState({}, "", "/admin"); setLoginError(""); setMode("admin"); }}>
              <i className="fa-solid fa-user-shield"></i> Admin Login
            </a>
          ) : (
            <button className="btn btn-ghost btn-sm" onClick={goHome}>
              <i className="fa-solid fa-house"></i> Home
            </button>
          )}
        </div>
      </div>

      {mode === "admin" && !adminAuthed ? (
        <div className="landing">
          <div className="landing-hero panel panel-pad" style={{maxWidth:620}}>
            <div className="landing-kicker"><i className="fa-solid fa-lock"></i> Admin Access</div>
            <h2 className="landing-title">Admin <span className="accent">Login</span></h2>
            <form onSubmit={submitAdminLogin} className="login-form" style={{marginTop:18}}>
              <label className="label" style={{marginBottom:6}}>Admin Email</label>
              <input className="field" type="email" value={adminEmailInput} onChange={e=>setAdminEmailInput(e.target.value)} placeholder="Email address" autoFocus />
              <label className="label" style={{marginBottom:6, marginTop:6}}>PIN</label>
              <input className="field mono" type="password" value={adminPinInput} onChange={e=>setAdminPinInput(e.target.value)} placeholder="PIN" />
              {loginError && <div className="login-error">{loginError}</div>}
              <div className="row">
                <button type="submit" className="btn btn-primary" style={{flex:1}}><i className="fa-solid fa-right-to-bracket"></i> Login</button>
                <button type="button" className="btn btn-ghost" onClick={goHome}><i className="fa-solid fa-house"></i> Go to Viewer</button>
              </div>
            </form>
          </div>
        </div>
      ) : (
      <>
      {isAdmin && (
      <div className="nav no-print">
        <button className={screen==="setup"?"active":""} onClick={goSetup}><i className="fa-solid fa-sliders"></i> Setup</button>
        <button className={screen==="auction"?"active":""} onClick={startAuction}><i className="fa-solid fa-gavel"></i> Live Auction <span className="nav-badge">{availablePlayers.length}</span></button>
        <button className={screen==="teams"?"active":""} onClick={goTeams}><i className="fa-solid fa-users"></i> Teams & Summary <span className="nav-badge">{soldCount}</span></button>
      </div>
      )}

      {isViewer && (
      <div className="nav no-print">
        <button className={screen==="auction"?"active":""} onClick={startAuction}><i className="fa-solid fa-tower-broadcast"></i> Live Auction</button>
        <button className={screen==="teams"?"active":""} onClick={goTeams}><i className="fa-solid fa-users"></i> Teams & Squads <span className="nav-badge">{soldCount}</span></button>
        <span className="chip chip-muted" style={{marginLeft:"auto"}}><i className="fa-solid fa-eye"></i> Watch-only (your view only)</span>
      </div>
      )}

      {isAdmin && screen === "setup" && (
        <div className="stack">
          <div className="panel panel-pad">
            <div className="panel-head">
              <div>
                <h2 className="panel-title">Auction <span className="accent">Setup</span></h2>
                <p className="panel-sub">Set player/team counts by typing values, adjust base price and team budgets, and connect a photo to each player number. Everything stays saved automatically.</p>
              </div>
              <div className="row">
                <button className="btn btn-ghost" onClick={exportCSV}><i className="fa-solid fa-file-csv"></i> Export CSV</button>
                <button className="btn btn-primary" onClick={startAuction}><i className="fa-solid fa-play"></i> Enter Live Auction</button>
              </div>
            </div>

            <div className="grid-4">
              <div className="stat">
                <div className="stat-k">Total Players</div>
                <div className="stat-v off">{players.length}</div>
              </div>
              <div className="stat">
                <div className="stat-k">Teams</div>
                <div className="stat-v off">{teams.length}</div>
              </div>
              <div className="stat">
                <div className="stat-k">Default Base</div>
                <div className="stat-v">{fmt(defaultBase)}</div>
              </div>
              <div className="stat">
                <div className="stat-k">Team Budget</div>
                <div className="stat-v">{fmt(defaultBudget)}</div>
              </div>
            </div>

            <div className="divider" style={{margin:"18px 0"}}></div>

            <div className="grid-2-eq">
              <div className="stack">
                <div className="label">Player Count (type any number)</div>
                <div className="row">
                  <input className="field mono" type="number" min="2" max="200" value={playerCountInput} onChange={e=>setPlayerCountInput(e.target.value)} />
                  <button className="btn btn-primary btn-sm" onClick={applyPlayerCount}>Apply</button>
                  <button className="btn btn-ghost btn-sm" onClick={addSinglePlayer}><i className="fa-solid fa-plus"></i> Add 1</button>
                  <button className="btn btn-ghost btn-sm" onClick={removeLastAvailable}><i className="fa-solid fa-minus"></i> Remove 1</button>
                </div>
                <p className="panel-sub" style={{margin:0}}>Large counts supported (up to 200). Wheel labels auto-adjust for readability.</p>
              </div>
              <div className="stack">
                <div className="label">Team Count (type any number)</div>
                <div className="row">
                  <input className="field mono" type="number" min="2" max="24" value={teamCountInput} onChange={e=>setTeamCountInput(e.target.value)} />
                  <button className="btn btn-primary btn-sm" onClick={applyTeamCount}>Apply</button>
                </div>
                <p className="panel-sub" style={{margin:0}}>You can rename teams and set each team's budget below.</p>
              </div>
              <div className="stack">
                <div className="label">Base Value For All Available Players</div>
                <div className="row">
                  <input className="field mono" type="number" min="0" step="50" value={baseInput} onChange={e=>setBaseInput(e.target.value)} />
                  <button className="btn btn-primary btn-sm" onClick={applyBaseToAll}>Apply to all</button>
                </div>
              </div>
              <div className="stack">
                <div className="label">Budget Limit For All Teams</div>
                <div className="row">
                  <input className="field mono" type="number" min="100" step="100" value={budgetInput} onChange={e=>setBudgetInput(e.target.value)} />
                  <button className="btn btn-primary btn-sm" onClick={applyBudgetToAll}>Apply to all</button>
                </div>
              </div>
            </div>
          </div>

          <div className="grid-2">
            <div className="panel panel-pad">
              <div className="panel-head">
                <div>
                  <h3 className="panel-title" style={{fontSize:24}}>Player <span className="accent">Pool</span></h3>
                  <p className="panel-sub">Connect a photo to each number. For fast setup, bulk-paste players below (one per line).</p>
                </div>
                <span className="chip chip-amber">{players.length} players</span>
              </div>

              <div className="panel" style={{padding:14, marginBottom:14, background:"rgba(7,43,39,.35)"}}>
                <div className="label">Quick Add / Update Players (paste list)</div>
                <p className="panel-sub" style={{margin:"0 0 8px"}}>
                  One player per line. Columns can be separated by tabs, commas, or two spaces, and can be in any order after the wheel number. Example:{" "}
                  <span className="mono">12&nbsp;&nbsp;Nikhil Krishnan&nbsp;&nbsp;Neendoor&nbsp;&nbsp;9916066863&nbsp;&nbsp;All-Rounder</span>.
                  Name, location, role, base value and mobile number are detected automatically.
                </p>
                <textarea
                  className="field"
                  style={{minHeight:96, resize:"vertical", lineHeight:1.45}}
                  aria-label="Player list"
                  placeholder={"12, Virat Sharma, Batsman, 1000, 9876543210\n13, Arjun Nair, Bowler, 1000"}
                  value={bulkText}
                  onChange={e=>setBulkText(e.target.value)}
                />
                <div className="row mt-8" style={{justifyContent:"space-between"}}>
                  <div className="muted" style={{fontSize:11}}>
                    {bulkText.trim() ? `${parseBulkPlayers(bulkText).length} row(s) detected. ` : ""}
                    Import matches rows to existing players by wheel number, so corrected names keep their photos. Photos are linked by wheel number.
                  </div>
                  <div className="row">
                    <label className="btn btn-ghost btn-sm" style={{cursor:"pointer"}}>
                      <i className="fa-solid fa-images"></i> Upload Numbered Photos
                      <input ref={photoUploadRef} type="file" accept="image/*" multiple style={{display:"none"}} onChange={async e=>{const input=e.currentTarget; await uploadPhotosByNumber(input.files); input.value="";}} />
                    </label>
                    <button className="btn btn-primary btn-sm" onClick={bulkAddPlayers} title="Update existing wheel numbers in place and add new ones. Keeps uploaded photos."><i className="fa-solid fa-user-plus"></i> Import / Update List</button>
                    <button className="btn btn-danger btn-sm" onClick={bulkReplacePlayers} title="Replace the whole list. Sales reset, but photos are kept by wheel number."><i className="fa-solid fa-file-import"></i> Replace All (keep photos)</button>
                  </div>
                </div>
              </div>

              <div className="list">
                {players.map(p => (
                  <div className={`player-row ${justSoldId===p.id?"just-sold":""} ${justUnsoldId===p.id?"just-unsold":""}`} key={p.id}>
                    <div style={{display:"flex", flexDirection:"column", gap:6, alignItems:"center"}}>
                      <div className="num-badge">#{p.number}</div>
                      <input className="field mono" type="number" min="1" style={{width:72,padding:"6px 8px",textAlign:"center"}} value={playerNumberDrafts[p.id] ?? p.number}
                        onChange={e=>setPlayerNumberDrafts(prev=>({...prev,[p.id]:e.target.value}))}
                        onBlur={e=>updatePlayerNumber(p.id,e.currentTarget.value)} title={p.photo ? "Remove the photo before changing this wheel number" : "Wheel number"} disabled={Boolean(p.photo)} />
                    </div>
                    {p.photo ? <img className="mini-avatar" src={p.photo} alt={p.name} /> : <div className="mini-avatar">{initials(p.name)}</div>}
                    <div className="row-main">
                      <input className="field" style={{padding:"8px 10px", marginBottom:6}} value={p.name} onChange={e=>updatePlayer(p.id,{name:e.target.value})} placeholder="Player name" />
                      <div className="row" style={{gap:8}}>
                        <select className="field" style={{padding:"8px 10px", maxWidth:200, minWidth:170, fontSize:14}} value={p.role} onChange={e=>updatePlayer(p.id,{role:e.target.value})}>
                          {["Batsman","Bowler","All-Rounder","Wicket-Keeper"].map(r=><option key={r} value={r}>{r}</option>)}
                        </select>
                        <input className="field mono" type="number" min="0" step="50" style={{padding:"8px 10px", maxWidth:120}} value={p.basePrice} onChange={e=>updatePlayer(p.id,{basePrice: Math.max(0, parseInt(e.target.value||"0",10)||0)})} />
                        <input className="field" style={{padding:"8px 10px", minWidth:200, maxWidth:240, fontSize:14}} value={p.place || ""} onChange={e=>updatePlayer(p.id,{place:e.target.value})} placeholder="Location" />
                        <input className="field" type="tel" inputMode="tel" style={{padding:"8px 10px", maxWidth:180}} value={p.mobile || ""} onChange={e=>updatePlayer(p.id,{mobile:e.target.value})} placeholder="Mobile number" />
                      </div>
                    </div>
                    <div className="row-actions" style={{flexDirection:"column", alignItems:"flex-end"}}>
                      <label className="btn btn-ghost btn-sm" style={{cursor:"pointer"}}>
                        <i className="fa-solid fa-camera"></i> Photo #{p.number}
                        <input type="file" accept="image/*" style={{display:"none"}} onChange={e=>{const input=e.currentTarget;const file=input.files?.[0];input.value="";handlePhoto(p.id,file);}} />
                      </label>
                      {p.photo && <button className="btn btn-ghost btn-sm" onClick={()=>removePlayerPhoto(p.id)}>Remove Photo</button>}
                      <span className={`chip ${p.status==="sold"?"chip-amber":p.status==="unsold"?"chip-danger":"chip-ok"}`}>{p.status}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="panel panel-pad">
              <div className="panel-head">
                <div>
                  <h3 className="panel-title" style={{fontSize:24}}>Teams & <span className="accent">Budgets</span></h3>
                  <p className="panel-sub">Edit team name, logo, and budget. Balance updates automatically after sales.</p>
                </div>
                <span className="chip chip-amber">{teams.length} teams</span>
              </div>
              <div className="list">
                {teams.map((t, idx) => {
                  const spent = players.filter(p=>p.soldTo===t.id).reduce((s,p)=>s+p.soldAmount,0);
                  return (
                    <div className={`team-card ${flashTeamId===t.id?"flash":""}`} key={t.id}>
                      <div className="team-top">
                        <div className="row" style={{alignItems:"flex-start", flex:1, minWidth:0}}>
                          {t.logo ? <img className="mini-avatar" src={t.logo} alt={t.name} style={{width:52,height:52,borderRadius:14}} /> : <div className="mini-avatar" style={{width:52,height:52,borderRadius:14}}>{initials(t.name)}</div>}
                          <div style={{flex:1, minWidth:0}}>
                            <div className="team-id">Team {idx+1}</div>
                            <input className="field" style={{padding:"9px 10px"}} value={t.name} onChange={e=>updateTeam(t.id,{name:e.target.value})} />
                          </div>
                        </div>
                        <div style={{textAlign:"right"}}>
                          <div className="team-id">Balance</div>
                          <div className={`team-bal ${dropTeamId===t.id?"drop":""}`}>{fmt(t.balance)}</div>
                        </div>
                      </div>
                      <div className="row" style={{justifyContent:"space-between"}}>
                        <label className="btn btn-ghost btn-sm" style={{cursor:"pointer"}}>
                          <i className="fa-solid fa-image"></i> {t.logo ? "Change Logo" : "Add Logo"}
                          <input type="file" accept="image/*" style={{display:"none"}} onChange={e=>handleTeamLogo(t.id, e.target.files?.[0])} />
                        </label>
                        {t.logo && <button className="btn btn-ghost btn-sm" onClick={()=>updateTeam(t.id,{logo:""})}>Remove logo</button>}
                      </div>
                      <div className="row">
                        <div style={{flex:1}}>
                          <div className="label" style={{marginBottom:6}}>Budget Limit</div>
                          <input className="field mono" type="number" min="0" step="100" value={t.budget}
                            onChange={e=>{
                              const budget = Math.max(0, parseInt(e.target.value||"0",10)||0);
                              updateTeam(t.id,{budget, balance: Math.max(0, budget - spent)});
                            }} />
                        </div>
                        <div style={{minWidth:120}}>
                          <div className="label" style={{marginBottom:6}}>Spent</div>
                          <div className="field mono" style={{background:"rgba(7,43,39,.35)"}}>{fmt(spent)}</div>
                        </div>
                      </div>
                      <div className="bar"><div className={`bar-fill ${(t.balance/t.budget*100) < 25 ? "low":""}`} style={{width:`${t.budget?Math.max(0,Math.min(100,(t.balance/t.budget)*100)):0}%`}}></div></div>
                    </div>
                  );
                })}
              </div>
              <div className="note-banner mt-16">
                <strong>Tip:</strong> You can change a team's budget/logo during setup or breaks. Balance is always <span className="mono">budget - spent</span>. Use the Player Pool bulk paste to load names fast.
              </div>
            </div>
          </div>

          <div className="panel panel-pad">
            <div className="spread">
              <div>
                <h3 className="panel-title" style={{fontSize:22}}>Danger <span className="accent">Zone</span></h3>
                <p className="panel-sub">Reset auction data and restore the initial setup.</p>
              </div>
              <button className="btn btn-danger" onClick={resetAll}><i className="fa-solid fa-rotate-left"></i> Reset All Data</button>
            </div>
          </div>
        </div>
      )}
      {screen === "auction" && (
        <div className="stack auction-page">
          <AuctionProgress sold={soldPlayers.length} unsold={unsoldPlayers.length} total={players.length} />
          {(isAdmin || auctionPaused) && (
            <div className="auction-pause-bar">
              {auctionPaused && (
                <span className="chip chip-danger"><i className="fa-solid fa-pause"></i> Auction Paused</span>
              )}
              {isAdmin && (
                <button className={`btn btn-sm ${auctionPaused ? "btn-primary" : "btn-danger"}`} onClick={toggleAuctionPause}>
                  <i className={`fa-solid ${auctionPaused ? "fa-play" : "fa-pause"}`}></i>
                  {auctionPaused ? "Resume Auction" : "Pause Auction"}
                </button>
              )}
            </div>
          )}
          {!activePlayer ? (
          <div className="auction-live-layout single">
            <div className="auction-wheel-pane panel panel-pad">
              <div className="panel-head">
                <div>
                  <h2 className="panel-title">Spin <span className="accent">Wheel</span></h2>
                  <p className="panel-sub">Spin to pick the next player. The selected player card will take the center stage.</p>
                </div>
                <span className="chip chip-amber"><i className="fa-solid fa-circle-notch"></i> {availablePlayers.length} in wheel</span>
              </div>

              <div className="wheel-stage">
                <div className="wheel-wrap">
                  <div className={`wheel-pointer ${isSpinning ? "ticking" : ""}`}></div>
                  <canvas ref={canvasRef} width={900} height={900} aria-label="Player number wheel"></canvas>
                  <button className="wheel-hub" onClick={doSpin} disabled={!canSpin} aria-label="Spin wheel">
                    <div>{isSpinning ? "..." : auctionPaused ? "PAUSED" : "SPIN"}</div>
                    <span>{availablePlayers.length} LEFT</span>
                  </button>
                </div>
                {isAdmin ? (
                <>
                <button id="spin-trigger" className="spin-btn" onClick={doSpin} disabled={!canSpin}>
                  <i className={`fa-solid ${isSpinning ? "fa-spinner fa-spin" : auctionPaused ? "fa-pause" : "fa-bolt"}`}></i>
                  {isSpinning ? "SPINNING..." : auctionPaused ? "AUCTION PAUSED" : "SPIN NEXT PLAYER"}
                </button>
                </>
                ) : (
                <div className="viewer-live-pill"><i className="fa-solid fa-broadcast-tower"></i> {isSpinning ? "Wheel Spinning..." : "Waiting for next spin"}</div>
                )}
                <div className="row" style={{justifyContent:"center"}}>
                  <span className="chip chip-muted"><i className="fa-solid fa-gavel"></i> Sold: {soldCount}</span>
                  <span className="chip chip-muted"><i className="fa-solid fa-user-clock"></i> Unsold: {unsoldPlayers.length}</span>
                  <button className="btn btn-ghost btn-sm" onClick={() => setShowBalances(true)}><i className="fa-solid fa-wallet"></i> {isAdmin ? "Check Balances (Break)" : "View Balances"}</button>
                </div>
              </div>
            </div>
          </div>
          ) : (
          <div className="auction-focus-layout">
            <div className="auction-focus-main">
                <div className={`focus-card-shell card-scene animate-card-deal ${soldAnim==="shake" ? "animate-punch-shake" : ""}`} key={revealKey}>
                  <div className={`focus-spotlight ${soldStamp ? "sold" : ""}`}></div>

                  <div className={`sold-punch ${(soldAnim==="punch" || soldAnim==="shake" || soldAnim==="settled") ? "sold-punch--active" : ""}`}>
                    <div className={`sold-ink-burst ${(soldAnim==="punch" || soldAnim==="shake" || soldAnim==="settled") ? "sold-ink-burst--active" : ""}`}></div>
                    <div className="sold-punch-badge">SOLD<span className="sold-punch-sub">Winter Cup</span></div>
                  </div>

                  <div className={`card-3d focus-card-3d ${cardFlipped ? "is-flipped" : ""}`}>
                    <div className="card-face card-back-face">
                      <div className="card-back-pattern"></div>
                      <div className="card-back-logo"><i className="fa-solid fa-snowflake"></i></div>
                      <div className="card-back-sub">Winter Cup 2026</div>
                      <div className="card-back-title">Player <span>Reveal</span></div>
                      <div className="muted" style={{fontSize:12, letterSpacing:".08em"}}>SPINNING THE LOT...</div>
                    </div>

                    <div className="card-face card-face--front card-front-face">
                      <div className="reveal-top">
                        <div className="slot-pill"><i className="fa-solid fa-hashtag"></i> Wheel No. {activePlayer.number}</div>
                        <div className="player-no">#{activePlayer.number}</div>
                      </div>
                      <div className="player-hero" style={{marginTop:10}}>
                        <div className="avatar avatar-focus">
                          <SafeImg src={activePlayer.photo} alt={activePlayer.name} fallback={<div className="avatar-initials">{initials(activePlayer.name)}</div>} />
                          <div className="avatar-badge">NO. {activePlayer.number}</div>
                        </div>
                        <div className="player-meta">
                          <div className="player-role">{activePlayer.role}</div>
                          <h3 className="player-name focus-name">{activePlayer.name || <span className="muted">Unnamed</span>}</h3>
                          {activePlayer.mobile && <div className="player-mobile"><i className="fa-solid fa-phone"></i> {activePlayer.mobile}</div>}
                          {activePlayer.place && <div className="player-mobile"><i className="fa-solid fa-location-dot"></i> {activePlayer.place}</div>}
                          <div className="meta-row">
                            <div className="meta-box">
                              <div className="meta-k">Base Value</div>
                              <div className="meta-v">{fmt(activePlayer.basePrice)}</div>
                            </div>
                            <div className="meta-box">
                              <div className="meta-k">Current Bid</div>
                              <div className={`meta-v amber bid-value-inline ${bidBumpKey ? "bump":""}`} key={bidBumpKey}>{fmt(currentBid)}</div>
                            </div>
                            <div className="meta-box">
                              <div className="meta-k">Status</div>
                              <div className="meta-v amber" style={{fontSize:16, fontFamily:"Quicksand"}}>{soldStamp ? "SOLD" : "BIDDING"}</div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

            <div className="panel panel-pad auction-bid-center">
              <div className="panel-head">
                <div>
                  <h2 className="panel-title">Bid <span className="accent">Details</span></h2>
                  <p className="panel-sub">Current bid, team assignment, and sold/unsold actions.</p>
                </div>
                {activePlayer && <span className="chip chip-amber">On Block</span>}
              </div>
              <div className="auction-bid-timer">
                <div className="auction-bid-timer-copy">
                  <strong>Bidding Countdown</strong>
                  <span>Adds 5 seconds for each bid</span>
                </div>
                <CircularCountdownTimer
                  ref={bidTimerRef}
                  initialSeconds={BID_TIMER_SECONDS}
                  onExpire={() => { if (isAdmin) markUnsold(); }}
                />
              </div>
              <div className="stack">
                  <div className="bid-panel">
                    <div className="bid-display">
                      <div className="bid-label">Current Bid</div>
                      <div className={`bid-value ${bidBumpKey ? "bump":""}`} key={bidBumpKey}>{fmt(currentBid)}</div>
                      <div className="bid-sub">Points {selectedTeam ? <>selected: <strong>{selectedTeam.name}</strong></> : "- select a team below"}</div>
                    </div>

                    {isAdmin ? (
                    <>
                    <div className="quick-bids">
                      {[100,200,500,1000].map(v => (
                        <button key={v} onClick={()=>bumpBid(v)} disabled={soldStamp}>+{v}</button>
                      ))}
                    </div>

                    <div className="row">
                      <div style={{flex:1}}>
                        <div className="label" style={{marginBottom:6}}>Set / Edit Bid (manual)</div>
                        <input className="field mono" type="number" min="0" step="50" value={currentBid} onChange={e=>setBidManual(e.target.value)} disabled={soldStamp} />
                      </div>
                      <div style={{paddingTop:22}}>
                        <button className="btn btn-ghost" onClick={()=>{ setCurrentBid(activePlayer.basePrice); setBidBumpKey(k=>k+1); }} disabled={soldStamp}>Reset to Base</button>
                      </div>
                    </div>
                    </>
                    ) : (
                      <div className="note-banner"><strong>Live bid:</strong> Admin is controlling bidding for this player.</div>
                    )}

                    <div>
                      <div className="spread mb-8">
                        <div className="label" style={{margin:0}}>{isAdmin ? "Sell To Team (balance shown)" : "Teams (live balances)"}</div>
                        <button className="btn btn-ghost btn-sm" onClick={()=>setShowBalances(true)}><i className="fa-solid fa-eye"></i> View all balances</button>
                      </div>
                      <div className="team-pick-grid">
                        {teams.map(t => {
                          const affordable = t.balance >= currentBid;
                          const selected = selectedTeamId === t.id;
                          return (
                            <button key={t.id}
                              className={`team-pick ${selected?"selected":""} ${flashTeamId===t.id?"pulse":""}`}
                              disabled={!isAdmin || !affordable || soldStamp}
                              onClick={()=>setSelectedTeamId(t.id)}
                              title={affordable ? (isAdmin ? `Assign to ${t.name}` : t.name) : "Not enough balance"}
                            >
                              <div className="team-pick-name">{t.name}</div>
                              <div className={`team-pick-bal ${!affordable?"low":""}`}>{fmt(t.balance)} pts</div>
                              {selected && <i className="fa-solid fa-circle-check team-pick-check"></i>}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {!soldStamp ? (
                      isAdmin ? (
                      <div className="row">
                        <button className="btn btn-primary" style={{flex:2}} onClick={markSold} disabled={!activePlayer || !selectedTeamId}>
                          <i className="fa-solid fa-gavel"></i> MARK SOLD
                        </button>
                        <button className="btn btn-danger" style={{flex:1}} onClick={markUnsold}>
                          <i className="fa-solid fa-xmark"></i> UNSOLD
                        </button>
                      </div>
                      ) : (
                        <div className="note-banner"><strong>Status:</strong> Waiting for admin decision (Sold / Unsold).</div>
                      )
                    ) : (
                      <div className="panel panel-pad" style={{background:"rgba(7,43,39,.45)"}}>
                        <div className="spread">
                          <div>
                            <div style={{fontWeight:800, fontSize:16, marginBottom:4}}><i className="fa-solid fa-circle-check" style={{color:"var(--amber)"}}></i> Sold to {lastSold?.teamName}</div>
                            <div className="muted" style={{fontSize:13}}>Amount: <span className="mono" style={{color:"var(--amber)"}}>{fmt(lastSold?.amount||0)} pts</span>. Added to team roster and points deducted.</div>
                          </div>
                          {isAdmin && <div className="row" style={{flexWrap:"wrap",justifyContent:"flex-end"}}>
                            <button className="btn btn-primary" onClick={nextSpin}><i className="fa-solid fa-forward"></i> Spin Next Player</button>
                          </div>}
                        </div>
                      </div>
                    )}
                  </div>
              </div>
            </div>
            </div>
          </div>
          )}

        </div>
      )}
      {screen === "teams" && (
        <div className="stack teams-print">
          <div className="panel panel-pad summary-panel">
            <div className="panel-head">
              <div>
                <h2 className="panel-title">Teams & <span className="accent">Summary</span></h2>
                <p className="panel-sub">Final roster view with photos, sold prices, and remaining balances. Print all teams or a single team squad.</p>
              </div>
              <div className="row no-print">
                {printTeamId && <button className="btn btn-ghost" onClick={()=>setPrintTeamId(null)}><i className="fa-solid fa-xmark"></i> Clear Squad Filter</button>}
                <button className="btn btn-ghost" onClick={exportCSV}><i className="fa-solid fa-file-csv"></i> Export CSV</button>
                <button className="btn btn-primary" onClick={()=>window.print()}><i className="fa-solid fa-print"></i> Print / Save PDF</button>
              </div>
            </div>
            <div className="grid-4">
              <div className="stat"><div className="stat-k">Sold</div><div className="stat-v">{soldCount}</div></div>
              <div className="stat"><div className="stat-k">Unsold</div><div className="stat-v off">{unsoldPlayers.length}</div></div>
              <div className="stat"><div className="stat-k">Remaining</div><div className="stat-v off">{availablePlayers.length}</div></div>
              <div className="stat"><div className="stat-k">Total Spent</div><div className="stat-v">{fmt(totalSpent)}</div></div>
            </div>
          </div>

          <div className="grid-2">
            <div className="panel panel-pad roster-panel">
              <div className="panel-head">
                <div>
                  <h3 className="panel-title" style={{fontSize:24}}>Team <span className="accent">Rosters</span></h3>
                  <p className="panel-sub">Each sold player appears in their team's list with photo and final bid.</p>
                </div>
              </div>
              <div className="stack">
                {teams.filter(team => !printTeamId || team.id === printTeamId).map(team => {
                  const roster = players.filter(p => p.status==="sold" && p.soldTo===team.id);
                  const spent = roster.reduce((s,p)=>s+p.soldAmount,0);
                  return (
                    <div className={`roster-team ${printTeamId === team.id ? "print-target" : ""}`} key={team.id}>
                      <div className="roster-head">
                      <div className="row" style={{alignItems:"center"}}>
                        <SafeImg className="mini-avatar" src={team.logo} alt={team.name} style={{width:52,height:52,borderRadius:14}} fallback={<div className="mini-avatar" style={{width:52,height:52,borderRadius:14}}>{initials(team.name)}</div>} />
                        <div>
                          <h4 className="roster-name">{team.name}</h4>
                          <div className="roster-meta">{roster.length} player(s)  Spent {fmt(spent)} pts</div>
                        </div>
                      </div>
                      <div className="row no-print">
                        <div className="roster-bal">Left: {fmt(team.balance)}</div>
                        <button className="btn btn-ghost btn-sm" onClick={()=>printTeamSquad(team.id)}><i className="fa-solid fa-print"></i> Print Squad</button>
                      </div>
                      <div className="roster-bal print-only">Left: {fmt(team.balance)}</div>
                    </div>
                      {roster.length === 0 ? (
                        <div className="empty-note">No players acquired yet.</div>
                      ) : (
                        <div className="squad-grid">
                          {roster.map((p, i) => (
                            <div className="squad-card" key={p.id} style={{animationDelay:`${i*40}ms`}}>
                              <SafeImg className="squad-photo" src={p.photo} alt={p.name} fallback={<div className="squad-photo">{initials(p.name)}</div>} />
                              <div className="squad-name">#{p.number} {p.name}</div>
                              <div className="squad-role">{p.role}</div>
                              {p.place && <div className="squad-mobile"><i className="fa-solid fa-location-dot"></i> {p.place}</div>}
                              {p.mobile && <div className="squad-mobile"><i className="fa-solid fa-phone"></i> {p.mobile}</div>}
                              <div className="squad-price">{fmt(p.soldAmount)} pts</div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="stack report-side">
              <div className="panel panel-pad">
                <div className="panel-head">
                  <div>
                    <h3 className="panel-title" style={{fontSize:24}}>Point <span className="accent">Balance Left</span></h3>
                    <p className="panel-sub">Live remaining purse for every team.</p>
                  </div>
                  <button className="btn btn-ghost btn-sm no-print" onClick={()=>setShowBalances(true)}><i className="fa-solid fa-expand"></i> Break view</button>
                </div>
                {teams.map((t, i) => {
                  const spent = t.budget - t.balance;
                  const pct = t.budget > 0 ? (t.balance / t.budget) * 100 : 0;
                  return (
                    <div className="balance-row" key={t.id}>
                      <div className="balance-rank">{String(i+1).padStart(2,"0")}</div>
                      {t.logo ? <img className="mini-avatar" src={t.logo} alt={t.name} style={{width:34,height:34,borderRadius:10}} /> : <div className="mini-avatar" style={{width:34,height:34,borderRadius:10,fontSize:12}}>{initials(t.name)}</div>}
                      <div className="balance-name">
                        <strong>{t.name}</strong>
                        <span>Budget {fmt(t.budget)}  Spent {fmt(spent)}</span>
                        <div className="bar" style={{marginTop:8}}><div className={`bar-fill ${pct < 25 ? "low":""}`} style={{width:`${pct}%`}}></div></div>
                      </div>
                      <div className="balance-amt">{fmt(t.balance)}</div>
                    </div>
                  );
                })}
              </div>

              <div className="panel panel-pad">
                <div className="panel-head">
                  <div>
                    <h3 className="panel-title" style={{fontSize:24}}>Unsold <span className="accent">Players</span></h3>
                    <p className="panel-sub">Unsold players can be re-queued into the wheel for another round.</p>
                  </div>
                  {isAdmin && <button className="btn btn-ghost btn-sm no-print" onClick={requeueUnsold} disabled={!unsoldPlayers.length}>
                    <i className="fa-solid fa-recycle"></i> Re-queue all
                  </button>}
                </div>
                {unsoldPlayers.length === 0 ? (
                  <div className="empty-note">No unsold players.</div>
                ) : (
                  <div className="list" style={{maxHeight:360}}>
                    {unsoldPlayers.map(p => (
                      <div className="player-row just-unsold" key={p.id}>
                        <div className="num-badge">#{p.number}</div>
                        {p.photo ? <img className="mini-avatar" src={p.photo} alt={p.name} /> : <div className="mini-avatar">{initials(p.name)}</div>}
                        <div className="row-main">
                          <div className="row-name">{p.name}</div>
                          <div className="row-sub">{p.role}{p.place ? ` • ${p.place}` : ""} • Base {fmt(p.basePrice)}</div>
                        </div>
                        <button className="btn btn-ghost btn-sm no-print" onClick={()=>requeueOne(p.id)}><i className="fa-solid fa-rotate-left"></i> Re-queue</button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="panel panel-pad">
                <div className="panel-head">
                  <div>
                    <h3 className="panel-title" style={{fontSize:24}}>Sold <span className="accent">History</span></h3>
                    <p className="panel-sub">All completed sales (latest first).</p>
                  </div>
                </div>
                {soldPlayers.length === 0 ? <div className="empty-note">No players sold yet.</div> : (
                  <div className="list" style={{maxHeight:320}}>
                    {[...soldPlayers].reverse().map(p => {
                      const team = teams.find(t=>t.id===p.soldTo);
                      return (
                        <div className="player-row" key={p.id}>
                          <div className="num-badge">#{p.number}</div>
                    <SafeImg className="mini-avatar" src={p.photo} alt={p.name} fallback={<div className="mini-avatar">{initials(p.name)}</div>} />
                          <div className="row-main">
                            <div className="row-name">{p.name}</div>
                            <div className="row-sub">{team?.name || "—"}</div>
                          </div>
                          <div className="mono" style={{color:"var(--amber)", fontWeight:700}}>{fmt(p.soldAmount)}</div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Auction ended popup */}
      {showEnded && (
        <div className="modal-backdrop" onClick={(e)=>{ if(e.target===e.currentTarget) { endedDismissedRef.current = true; setShowEnded(false); } }}>
          <div className="modal" role="dialog" aria-modal="true">
            <div className="modal-head">
              <div>
                <div className="modal-kicker"><i className="fa-solid fa-trophy"></i> All Numbers Selected</div>
                <h2 className="modal-title">Auction <span>Ended</span></h2>
                <p className="panel-sub" style={{marginTop:10}}>Every player has been drawn. Here is the current team list. You can still re-queue unsold players if needed.</p>
              </div>
              <button className="icon-btn no-print" onClick={()=>{ endedDismissedRef.current = true; setShowEnded(false); }} aria-label="Close"><i className="fa-solid fa-xmark"></i></button>
            </div>

            <div className="grid-4" style={{marginBottom:18}}>
              <div className="stat"><div className="stat-k">Sold</div><div className="stat-v">{soldCount}</div></div>
              <div className="stat"><div className="stat-k">Unsold</div><div className="stat-v off">{unsoldPlayers.length}</div></div>
              <div className="stat"><div className="stat-k">Total Spent</div><div className="stat-v">{fmt(totalSpent)}</div></div>
              <div className="stat"><div className="stat-k">Teams</div><div className="stat-v off">{teams.length}</div></div>
            </div>

            <div className="stack">
              {teams.filter(team => !printTeamId || team.id === printTeamId).map(team => {
                const roster = players.filter(p => p.status==="sold" && p.soldTo===team.id);
                return (
                  <div className="roster-team" key={team.id}>
                    <div className="roster-head">
                      <div className="row" style={{alignItems:"center"}}>
                        <SafeImg className="mini-avatar" src={team.logo} alt={team.name} style={{width:52,height:52,borderRadius:14}} fallback={<div className="mini-avatar" style={{width:52,height:52,borderRadius:14}}>{initials(team.name)}</div>} />
                        <div>
                          <h4 className="roster-name">{team.name}</h4>
                          <div className="roster-meta">{roster.length} player(s)  Balance left {fmt(team.balance)} pts</div>
                        </div>
                      </div>
                      <div className="roster-bal">{fmt(team.balance)} left</div>
                    </div>
                    {roster.length === 0 ? <div className="empty-note">No players acquired.</div> : (
                      <div className="squad-grid">
                        {roster.map(p => (
                          <div className="squad-card" key={p.id}>
                            <SafeImg className="squad-photo" src={p.photo} alt={p.name} fallback={<div className="squad-photo">{initials(p.name)}</div>} />
                            <div className="squad-name">#{p.number} {p.name}</div>
                            {p.place && <div className="squad-mobile"><i className="fa-solid fa-location-dot"></i> {p.place}</div>}
                            {p.mobile && <div className="squad-mobile"><i className="fa-solid fa-phone"></i> {p.mobile}</div>}
                            <div className="squad-price">{fmt(p.soldAmount)} pts</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="row mt-16 no-print" style={{justifyContent:"space-between"}}>
              <div className="row">
                {isAdmin && unsoldPlayers.length > 0 && <button className="btn btn-ghost" onClick={()=>{ endedDismissedRef.current = true; setShowEnded(false); requeueUnsold(); setScreen("auction"); }}><i className="fa-solid fa-recycle"></i> Re-queue Unsold & Continue</button>}
              </div>
              <div className="row">
                <button className="btn btn-ghost" onClick={()=>{ endedDismissedRef.current = true; setShowEnded(false); setScreen("teams"); }}><i className="fa-solid fa-users"></i> Open Full Summary</button>
                <button className="btn btn-primary" onClick={()=>window.print()}><i className="fa-solid fa-print"></i> Print / Save PDF</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showBalances && <TeamBalancesModal onClose={()=>setShowBalances(false)} />}

      {/* Toasts */}
      <div className="toasts" aria-live="polite">
        {toasts.map(t => (
          <div className={`toast ${t.type==="err"?"err":""}`} key={t.id}>
            <i className={`fa-solid ${t.type==="err"?"fa-circle-exclamation":"fa-circle-check"}`}></i>
            <span>{t.msg}</span>
          </div>
        ))}
      </div>

      {/* Confetti */}
      {confettiOn && <ConfettiBurst />}
      </>
      )}
    </div>
  );
}

function ConfettiBurst() {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    const W = window.innerWidth, H = window.innerHeight;
    canvas.width = W*dpr; canvas.height = H*dpr; canvas.style.width=W+"px"; canvas.style.height=H+"px";
    ctx.setTransform(dpr,0,0,dpr,0,0);
    const colors = ["#F2B632","#F4F6F5","#7DD3C7","#F7D06A","#D99A18","#BFEBD5"];
    const pieces = Array.from({length: 140}, () => ({
      x: W*0.5 + (Math.random()-0.5)*180,
      y: H*0.35 + (Math.random()-0.5)*80,
      vx: (Math.random()-0.5)*10,
      vy: -Math.random()*10 - 4,
      g: 0.25 + Math.random()*0.15,
      s: 5 + Math.random()*8,
      r: Math.random()*Math.PI,
      vr: (Math.random()-0.5)*0.2,
      c: colors[Math.floor(Math.random()*colors.length)],
      life: 1
    }));
    let raf;
    const tick = () => {
      ctx.clearRect(0,0,W,H);
      let alive = false;
      pieces.forEach(p => {
        p.vy += p.g; p.x += p.vx; p.y += p.vy; p.r += p.vr; p.life -= 0.008;
        if (p.life > 0 && p.y < H+40) {
          alive = true;
          ctx.save(); ctx.globalAlpha = Math.max(0,p.life);
          ctx.translate(p.x,p.y); ctx.rotate(p.r);
          ctx.fillStyle = p.c; ctx.fillRect(-p.s/2,-p.s/2,p.s,p.s*0.6);
          ctx.restore();
        }
      });
      if (alive) raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} className="confetti" />;
}
