'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { getSupabase } from '../lib/supabase.js';
import { loadCategories } from '../lib/data.js';
import { UserContext, displayName } from './User.js';
import Picto from './Picto.js';
import ConfirmHost from './ConfirmHost.js';
import { cacheClear } from '../lib/cache.js';
import { peekUndo, runUndo, subscribeUndo, clearUndo } from '../lib/undo.js';

const UndoIcon = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3 2 6l3 3M2 6h7a4 4 0 0 1 0 8H6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
);

// [chemin, libellé du menu latéral, libellé court (barre mobile)]
const SECTION = { transactions: 'sec-ops', pots: 'sec-pots', patrimoine: 'sec-pat', reglages: 'sec-set' };
const LINK_SEC = { transactions: 'sec-ops', pots: 'sec-pots', patrimoine: 'sec-pat' };

const ICON = { '/': 'dash', '/transactions': 'ops', '/pots': 'pots', '/patrimoine': 'pat', '/reglages': 'set' };

const NAV = [
  ['/', 'Tableau de bord', 'Accueil'], ['/transactions', 'Opérations'],
  ['/pots', 'Pots'], ['/patrimoine', 'Patrimoine'], ['/reglages', 'Réglages'],
];

function Login() {
  const [email, setEmail] = useState('');
  const [pwd, setPwd] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setErr('');
    const { error } = await getSupabase().auth.signInWithPassword({ email, password: pwd });
    if (error) setErr('Email ou mot de passe incorrect.');
    setBusy(false);
  }

  return (
    <form className="login" onSubmit={submit}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="mascot-login" src="/budj.png" alt="" width="132" height="132" />
      <h1>Bud-J</h1>
      <input type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required />
      <input type="password" placeholder="Mot de passe" value={pwd} onChange={(e) => setPwd(e.target.value)} autoComplete="current-password" required />
      <button className="btn" disabled={busy}>Se connecter</button>
      {err && <p className="err">{err}</p>}
    </form>
  );
}

export default function Shell({ children }) {
  const [session, setSession] = useState(undefined);
  const [fatal, setFatal] = useState('');
  const [ready, setReady] = useState(false);
  const path = usePathname();
  const router = useRouter();
  const [dir, setDir] = useState('');
  const pathRef = useRef(path);
  pathRef.current = path;
  const uid = session ? session.user.id : null;

  useEffect(() => {
    try {
      const sb = getSupabase();
      sb.auth.getSession().then(({ data }) => setSession(data.session));
      const { data } = sb.auth.onAuthStateChange((_e, s) => setSession(s));
      return () => data.subscription.unsubscribe();
    } catch (e) {
      setFatal('Configuration manquante : NEXT_PUBLIC_SUPABASE_URL et NEXT_PUBLIC_SUPABASE_ANON_KEY (voir README).');
    }
  }, []);

  useEffect(() => {
    if (!uid) { setReady(false); return; }
    let off = false;
    loadCategories().then(() => { if (!off) setReady(true); });
    return () => { off = true; };
  }, [uid]);

  const [undoLabel, setUndoLabel] = useState(null);
  const [toast, setToast] = useState('');
  useEffect(() => {
    const f = () => { const i = peekUndo(); setUndoLabel(i ? i.label : null); };
    f();
    return subscribeUndo(f);
  }, []);
  useEffect(() => { if (!uid) { clearUndo(); cacheClear(); } }, [uid]);
  const doUndo = useCallback(async () => {
    try { const l = await runUndo(); if (l) setToast(`Annulé : ${l}`); }
    catch (e) { setToast(`Annulation impossible : ${(e && e.message) || e}`); }
  }, []);
  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(''), 3500);
    return () => clearTimeout(t);
  }, [toast]);
  // Ctrl/Cmd+Z : annule la dernière action, sauf pendant la saisie de texte (annulation native du champ).
  useEffect(() => {
    const k = (e) => {
      if (!((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z')) return;
      const el = document.activeElement, tag = el && el.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el && el.isContentEditable)) return;
      if (peekUndo()) { e.preventDefault(); doUndo(); }
    };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [doUndo]);

  // Mobile : balayer horizontalement passe à la section voisine (hors zones défilantes, curseurs, fenêtres).
  useEffect(() => {
    if (!uid) return undefined;
    const order = NAV.map((n) => n[0]);
    let start = null;
    const blocked = (el) => {
      for (let n = el; n && n !== document.body; n = n.parentElement) {
        if (n.matches && n.matches('input[type=range], textarea, emoji-picker, .modal, .recharts-wrapper, .batchbar')) return true;
        const cs = getComputedStyle(n);
        if ((cs.overflowX === 'auto' || cs.overflowX === 'scroll') && n.scrollWidth > n.clientWidth + 2) return true;
      }
      return false;
    };
    const onStart = (e) => {
      const x0 = e.touches[0].clientX;
      // 20 px de bord exclus : gestes « retour » du système.
      if (e.touches.length !== 1 || window.innerWidth >= 900 || x0 < 20 || x0 > window.innerWidth - 20 || blocked(e.target)) { start = null; return; }
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() };
    };
    const onEnd = (e) => {
      const s = start; start = null;
      if (!s) return;
      const t = e.changedTouches[0], dx = t.clientX - s.x, dy = t.clientY - s.y;
      if (Math.abs(dx) < 80 || Math.abs(dx) < Math.abs(dy) * 2 || Date.now() - s.t > 700) return;
      const p = pathRef.current;
      const cur = order.findIndex((h) => (h === '/' ? p === '/' : p.startsWith(h)));
      const next = dx < 0 ? cur + 1 : cur - 1;
      if (cur < 0 || next < 0 || next >= order.length) return;
      setDir(dx < 0 ? 'next' : 'prev');
      router.push(order[next]);
      setTimeout(() => setDir(''), 500);
    };
    document.addEventListener('touchstart', onStart, { passive: true });
    document.addEventListener('touchend', onEnd, { passive: true });
    return () => { document.removeEventListener('touchstart', onStart); document.removeEventListener('touchend', onEnd); };
  }, [uid, router]);

  if (fatal) return <div className="center err">{fatal}</div>;
  if (session === undefined) return <div className="center muted">Chargement…</div>;
  if (!session) return <Login />;

  return (
    <div className="app">
      <header className="mobilebar">
        <span className="mbrand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/budj.png" alt="" width="34" height="34" />Bud-J
        </span>
        <button className="undo mob" onClick={doUndo} disabled={!undoLabel} aria-label="Annuler la dernière modification"><UndoIcon /></button>
        <button className="logout mob" onClick={() => getSupabase().auth.signOut()}>Déconnexion</button>
      </header>
      <nav className="nav">
        <span className="brand">Bud-J</span>
        {NAV.map(([href, label, short]) => (
          <Link key={href} href={href} className={((href === '/' ? path === '/' : path.startsWith(href)) ? 'on ' : '') + (LINK_SEC[href.split('/')[1]] || '')}>
            <Picto name={ICON[href]} />
            <span className="navlbl">{short ? <><span className="lg">{label}</span><span className="sm">{short}</span></> : label}</span>
          </Link>
        ))}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="mascot desk" src="/budj.png" alt="Bud-J" width="150" height="150" />
        <button className="undo desk" onClick={doUndo} disabled={!undoLabel} title={undoLabel ? `Annuler : ${undoLabel} (Ctrl+Z)` : 'Rien à annuler'}>
          <UndoIcon /> <span>Annuler</span>
        </button>
        <button className="logout desk" onClick={() => getSupabase().auth.signOut()}>Se déconnecter</button>
      </nav>
      <main key={path} className={'main ' + (SECTION[path.split('/')[1]] || '') + (dir ? ` enter-${dir}` : '')}>
        {ready
          ? <UserContext.Provider value={{ name: displayName(session.user) }}>{children}</UserContext.Provider>
          : <p className="muted">Chargement…</p>}
      </main>
      {toast && <div className="toast" role="status">{toast}</div>}
      <ConfirmHost />
    </div>
  );
}
