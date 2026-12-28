import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  CalendarDays, CheckCircle2, CloudUpload, FileImage, History, LayoutDashboard,
  LogOut, Plus, RefreshCw, ShieldCheck, Upload, Zap
} from 'lucide-react';
import { api, type ProgramSummary } from './api';

type Page = 'dashboard' | 'import' | 'history';
type AuthState = 'checking' | 'signed-out' | 'signed-in';

function formatDate(value: string) {
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long' }).format(new Date(value));
}

function formatBytes(value: number) {
  return value < 1024 * 1024 ? `${Math.round(value / 1024)} Ko` : `${(value / 1024 / 1024).toFixed(1)} Mo`;
}

function App() {
  const [auth, setAuth] = useState<AuthState>('checking');
  const [page, setPage] = useState<Page>('dashboard');
  const [password, setPassword] = useState('');
  const [programs, setPrograms] = useState<ProgramSummary[]>([]);
  const [loadingPrograms, setLoadingPrograms] = useState(false);
  const [error, setError] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [uploadMessage, setUploadMessage] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const loadPrograms = useCallback(async () => {
    setLoadingPrograms(true);
    setError('');
    try {
      const result = await api.programs();
      setPrograms(result.programs);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible de charger les programmes.');
    } finally {
      setLoadingPrograms(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api.session().then(() => {
      if (active) setAuth('signed-in');
    }).catch(() => {
      if (active) setAuth('signed-out');
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (auth === 'signed-in') void loadPrograms();
  }, [auth, loadPrograms]);

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoginBusy(true);
    setError('');
    try {
      await api.login(password);
      setPassword('');
      setAuth('signed-in');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Connexion impossible.');
    } finally {
      setLoginBusy(false);
    }
  }

  async function handleLogout() {
    try {
      await api.logout();
    } finally {
      setPrograms([]);
      setAuth('signed-out');
      setPage('dashboard');
    }
  }

  async function handleUpload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedFiles.length) return;
    setUploadBusy(true);
    setError('');
    setUploadMessage('');
    try {
      const result = await api.upload(selectedFiles);
      setUploadMessage(`${result.accepted.length} image(s) conservée(s) sur le serveur. Lot : ${result.batchId}. L'extraction automatique sera activée dans une prochaine étape.`);
      setSelectedFiles([]);
      if (fileRef.current) fileRef.current.value = '';
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Échec de l’import.');
    } finally {
      setUploadBusy(false);
    }
  }

  if (auth === 'checking') {
    return <main className="auth-screen"><div className="auth-card"><span className="brand-mark"><Zap size={21} fill="currentColor" /></span><p>Vérification de la session opérateur…</p></div></main>;
  }

  if (auth === 'signed-out') {
    return (
      <main className="auth-screen">
        <form className="auth-card" onSubmit={handleLogin}>
          <span className="brand-mark"><Zap size={21} fill="currentColor" /></span>
          <div className="eyebrow">ESPACE SÉCURISÉ</div>
          <h1>SOCADEL Smart Planner</h1>
          <p>Connectez-vous pour gérer les communiqués et contrôler les programmes.</p>
          <label htmlFor="operator-password">Mot de passe opérateur</label>
          <input id="operator-password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={1} />
          {error && <div className="form-error" role="alert">{error}</div>}
          <button className="primary-button" type="submit" disabled={loginBusy}>{loginBusy ? 'Connexion…' : 'Se connecter'}</button>
          <small><ShieldCheck size={14} /> Session privée · Cookie sécurisé · 8 heures</small>
        </form>
      </main>
    );
  }

  const visiblePrograms = page === 'history'
    ? programs.filter((program) => program.status === 'VALIDATED')
    : programs;

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#accueil" onClick={(event) => { event.preventDefault(); setPage('dashboard'); }}>
          <span className="brand-mark"><Zap size={21} fill="currentColor" /></span>
          <span><strong>SOCADEL</strong><small>SMART PLANNER</small></span>
        </a>
        <div className="side-label">ESPACE OPÉRATEUR</div>
        <button className={`nav-item ${page === 'dashboard' ? 'active' : ''}`} onClick={() => setPage('dashboard')}><LayoutDashboard size={18} /> Programmes</button>
        <button className={`nav-item ${page === 'import' ? 'active' : ''}`} onClick={() => setPage('import')}><CloudUpload size={18} /> Nouvel import</button>
        <button className={`nav-item ${page === 'history' ? 'active' : ''}`} onClick={() => setPage('history')}><History size={18} /> Historique validé</button>
        <div className="sidebar-bottom"><span className="online-dot" /> Session opérateur active</div>
      </aside>
      <section className="main-area">
        <header className="topbar">
          <div className="breadcrumb">Espace opérateur <span>/</span> {page === 'import' ? 'Nouvel import' : page === 'history' ? 'Historique validé' : 'Programmes'}</div>
          <div className="topbar-right"><span className="today"><CalendarDays size={16} /> {formatDate(new Date().toISOString())}</span><button className="logout-button" onClick={() => void handleLogout()} aria-label="Déconnexion"><LogOut size={17} /></button></div>
        </header>
        <div className="content">
          {page === 'import' ? (
            <>
              <div className="welcome-row"><div><div className="eyebrow">NOUVEAU TRAITEMENT</div><h1>Importer un communiqué</h1><p className="subtitle">Les images seront conservées en privé sur le serveur pour leur analyse.</p></div></div>
              <form className="upload-zone" onSubmit={handleUpload}>
                <div className="upload-icon"><CloudUpload size={27} /></div>
                <h2>Sélectionnez les images officielles</h2>
                <p>JPEG, PNG ou WebP · 15 Mo maximum par image · 20 images maximum</p>
                <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => setSelectedFiles(Array.from(event.target.files ?? []).slice(0, 20))} />
                {selectedFiles.length > 0 && <div className="selected-files"><strong>{selectedFiles.length} fichier(s) sélectionné(s)</strong>{selectedFiles.map((file) => <span key={file.name + file.size}>{file.name} · {formatBytes(file.size)}</span>)}</div>}
                <button className="primary-button" type="submit" disabled={!selectedFiles.length || uploadBusy}><Upload size={17} /> {uploadBusy ? 'Envoi en cours…' : 'Envoyer au serveur'}</button>
              </form>
              {uploadMessage && <div className="notice-box"><CheckCircle2 size={18} /><p>{uploadMessage}</p></div>}
            </>
          ) : (
            <>
              <div className="welcome-row">
                <div><div className="eyebrow">{page === 'history' ? 'ARCHIVES' : 'CENTRE DE PILOTAGE'}</div><h1>{page === 'history' ? 'Programmes validés' : 'Programmes enregistrés'}</h1><p className="subtitle">Données chargées depuis le serveur SOCADEL Smart Planner.</p></div>
                <button className="primary-button" onClick={() => setPage('import')}><Plus size={18} /> Nouvel import</button>
              </div>
              <div className="stats-grid">
                <article className="stat-card"><div className="stat-icon blue"><FileImage size={19} /></div><span className="stat-label">Programmes enregistrés</span><strong>{programs.length}</strong><small>Résultats retournés par l’API</small></article>
                <article className="stat-card"><div className="stat-icon green"><CheckCircle2 size={19} /></div><span className="stat-label">Programmes validés</span><strong>{programs.filter((item) => item.status === 'VALIDATED').length}</strong><small>Validation opérateur terminée</small></article>
                <article className="stat-card"><div className="stat-icon violet"><History size={19} /></div><span className="stat-label">À contrôler</span><strong>{programs.filter((item) => item.status === 'REVIEW_REQUIRED').length}</strong><small>En attente de revue</small></article>
              </div>
              <div className="section-heading"><div><h2>{page === 'history' ? 'Archives validées' : 'Derniers programmes'}</h2><p>Les programmes non encore extraits n’apparaissent pas dans cette liste.</p></div><button className="refresh-button" onClick={() => void loadPrograms()} disabled={loadingPrograms}><RefreshCw size={15} /> Actualiser</button></div>
              {error && <div className="form-error" role="alert">{error}</div>}
              {loadingPrograms ? <div className="empty-state">Chargement des programmes…</div> : visiblePrograms.length === 0 ? (
                <div className="empty-state"><FileImage size={28} /><strong>Aucun programme pour le moment</strong><span>Importez un communiqué. Les programmes apparaîtront ici après extraction.</span><button className="primary-button" onClick={() => setPage('import')}><Plus size={17} /> Importer un communiqué</button></div>
              ) : (
                <div className="program-list">{visiblePrograms.map((program) => <article className="program-card" key={program.id}><div className="program-icon"><FileImage size={20} /></div><div className="program-info"><strong>Programme du {formatDate(program.programDate)}</strong><span>{program._count.entries} ligne(s) · Créé le {formatDate(program.createdAt)}</span></div><span className={`status ${program.status === 'VALIDATED' ? 'green' : 'amber'}`}>{program.status === 'VALIDATED' ? 'Validé' : program.status === 'REVIEW_REQUIRED' ? 'À contrôler' : program.status}</span></article>)}</div>
              )}
            </>
          )}
          {error && page === 'import' && <div className="form-error" role="alert">{error}</div>}
          <footer>SOCADEL SMART PLANNER <span>•</span> Données réelles, contrôlées et traçables.</footer>
        </div>
      </section>
    </main>
  );
}

export default App;
