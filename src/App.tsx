import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle, ArrowLeft, CalendarDays, Check, CheckCircle2, CloudUpload, FileImage,
  History, LayoutDashboard, LogOut, Plus, RefreshCw, Save, ShieldCheck, Upload, Download,
  X, Zap, Trash2
} from 'lucide-react';
import { api, type EntryUpdate, type ProgramDetail, type ProgramSummary, type ScheduleEntry } from './api';

type Page = 'dashboard' | 'import' | 'history';
type AuthState = 'checking' | 'signed-out' | 'signed-in';

function formatDate(value: string) {
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long' }).format(new Date(value));
}

function formatBytes(value: number) {
  return value < 1024 * 1024 ? `${Math.round(value / 1024)} Ko` : `${(value / 1024 / 1024).toFixed(1)} Mo`;
}

function entryDraft(entry: ScheduleEntry): EntryUpdate {
  return {
    region: entry.region,
    city: entry.city,
    sector: entry.sector,
    startTime: entry.startTime,
    endTime: entry.endTime,
    endsNextDay: entry.endsNextDay,
    rawText: entry.rawText
  };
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
  const [extractBusy, setExtractBusy] = useState(false);
  const [uploadedBatchId, setUploadedBatchId] = useState<string | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [uploadMessage, setUploadMessage] = useState('');
  const [selectedProgramId, setSelectedProgramId] = useState<string | null>(null);
  const [programDetail, setProgramDetail] = useState<ProgramDetail | null>(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const [detailActionBusy, setDetailActionBusy] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [deletingProgramId, setDeletingProgramId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, EntryUpdate>>({});
  const [sourceImages, setSourceImages] = useState<Record<string, string>>({});
  const [programDateDraft, setProgramDateDraft] = useState('');
  const [notice, setNotice] = useState('');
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

  const refreshProgramDetail = useCallback(async (programId: string) => {
    const result = await api.program(programId);
    setProgramDetail(result.program);
    setProgramDateDraft(result.program.programDate.slice(0, 10));
    setDrafts(Object.fromEntries(result.program.entries.map((entry) => [entry.id, entryDraft(entry)])));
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

  useEffect(() => {
    if (!selectedProgramId) {
      setProgramDetail(null);
      setSourceImages({});
      return;
    }
    let active = true;
    setDetailBusy(true);
    setError('');
    refreshProgramDetail(selectedProgramId).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Impossible de charger ce programme.');
    }).finally(() => {
      if (active) setDetailBusy(false);
    });
    return () => { active = false; };
  }, [selectedProgramId, refreshProgramDetail]);

  useEffect(() => {
    if (!programDetail) {
      setSourceImages({});
      return;
    }
    let active = true;
    const createdUrls: string[] = [];
    Promise.all(programDetail.batch.sources.map(async (source) => {
      try {
        const blob = await api.sourceContent(source.id);
        const url = URL.createObjectURL(blob);
        createdUrls.push(url);
        return [source.id, url] as const;
      } catch {
        return [source.id, ''] as const;
      }
    })).then((pairs) => {
      if (active) setSourceImages(Object.fromEntries(pairs));
    });
    return () => {
      active = false;
      createdUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [programDetail]);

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
      setSelectedProgramId(null);
      setAuth('signed-out');
      setPage('dashboard');
    }
  }

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedFiles.length) return;
    setUploadBusy(true);
    setError('');
    setUploadMessage('');
    try {
      const result = await api.upload(selectedFiles);
      const rejectedText = result.rejected.length ? ` ${result.rejected.length} fichier(s) refusé(s).` : '';
      setUploadedBatchId(result.batchId);
      setUploadMessage(`${result.accepted.length} image(s) conservée(s) sur le serveur. Lot prêt pour l’analyse.${rejectedText}`);
      setSelectedFiles([]);
      if (fileRef.current) fileRef.current.value = '';
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Échec de l’import.');
    } finally {
      setUploadBusy(false);
    }
  }


  async function handleExtractBatch() {
    if (!uploadedBatchId) return;
    setExtractBusy(true);
    setError('');
    setUploadMessage('');
    try {
      const result = await api.extractBatch(uploadedBatchId);
      setUploadMessage(`Analyse terminée : ${result.entriesCreated} ligne(s) détectée(s) pour le ${formatDate(result.programDate)}. Elles restent toutes à contrôler.${result.warnings.length ? ` ${result.warnings.length} avertissement(s) documentaire(s).` : ''}`);
      setUploadedBatchId(null);
      setSelectedProgramId(result.programId);
      setPage('dashboard');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'L’analyse du lot a échoué.');
    } finally {
      setExtractBusy(false);
    }
  }

  function openProgram(programId: string) {
    setError('');
    setNotice('');
    setSelectedProgramId(programId);
  }

  function closeProgram() {
    setSelectedProgramId(null);
    setProgramDetail(null);
    setNotice('');
    void loadPrograms();
  }

  function updateDraft(entryId: string, field: keyof EntryUpdate, value: string | boolean | null) {
    setDrafts((current) => ({
      ...current,
      [entryId]: { ...current[entryId], [field]: value }
    }));
  }

  async function saveEntry(entryId: string) {
    const draft = drafts[entryId];
    if (!draft || !selectedProgramId) return;
    setDetailActionBusy(true);
    setError('');
    setNotice('');
    try {
      await api.updateEntry(entryId, draft);
      await refreshProgramDetail(selectedProgramId);
      setNotice('Correction enregistrée. Cette ligne doit être validée à nouveau.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible d’enregistrer la correction.');
    } finally {
      setDetailActionBusy(false);
    }
  }

  async function reviewEntry(entryId: string, reviewStatus: 'VALIDATED' | 'REJECTED') {
    if (!selectedProgramId) return;
    setDetailActionBusy(true);
    setError('');
    setNotice('');
    try {
      await api.reviewEntry(entryId, reviewStatus);
      await refreshProgramDetail(selectedProgramId);
      setNotice(reviewStatus === 'VALIDATED' ? 'Ligne validée.' : 'Ligne signalée comme rejetée.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible de mettre à jour le statut.');
    } finally {
      setDetailActionBusy(false);
    }
  }

  async function saveProgramDate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedProgramId) return;
    setDetailActionBusy(true);
    setError('');
    try {
      await api.updateProgramDate(selectedProgramId, programDateDraft);
      await refreshProgramDetail(selectedProgramId);
      setNotice('Date du programme mise à jour.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible de modifier la date.');
    } finally {
      setDetailActionBusy(false);
    }
  }

  async function deleteProgram(programId: string, programDate: string) {
    const confirmed = window.confirm(
      `Supprimer définitivement le programme du ${formatDate(programDate)} ?\\n\\nToutes ses lignes, ses images sources et les données du lot associé seront supprimées. Cette action est irréversible.`
    );
    if (!confirmed) return;

    setDeletingProgramId(programId);
    setError('');
    setNotice('');
    try {
      const result = await api.deleteProgram(programId);
      if (selectedProgramId === programId) {
        setSelectedProgramId(null);
        setProgramDetail(null);
        setSourceImages({});
      }
      setNotice(result.message);
      await loadPrograms();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible de supprimer ce programme.');
    } finally {
      setDeletingProgramId(null);
    }
  }

  async function downloadProgramPdf() {
    if (!programDetail || programDetail.status !== 'VALIDATED') return;
    setPdfBusy(true);
    setError('');
    try {
      const blob = await api.programPdf(programDetail.id);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `socadel-programme-${programDetail.programDate.slice(0, 10)}.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Le téléchargement du PDF a échoué.');
    } finally {
      setPdfBusy(false);
    }
  }

  async function validateProgram() {
    if (!selectedProgramId) return;
    setDetailActionBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await api.validateProgram(selectedProgramId);
      setNotice(`Programme validé : ${result.entriesValidated} ligne(s) contrôlée(s).`);
      await refreshProgramDetail(selectedProgramId);
      await loadPrograms();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Le programme ne peut pas encore être validé.');
    } finally {
      setDetailActionBusy(false);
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
  const reviewedCount = programDetail?.entries.filter((entry) => entry.reviewStatus === 'VALIDATED').length ?? 0;
  const pendingCount = programDetail?.entries.filter((entry) => entry.reviewStatus !== 'VALIDATED').length ?? 0;
  const canValidate = Boolean(programDetail && programDetail.status === 'REVIEW_REQUIRED' && programDetail.entries.length > 0 && pendingCount === 0);

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#accueil" onClick={(event) => { event.preventDefault(); setPage('dashboard'); setSelectedProgramId(null); }}>
          <span className="brand-mark"><Zap size={21} fill="currentColor" /></span>
          <span><strong>SOCADEL</strong><small>SMART PLANNER</small></span>
        </a>
        <div className="side-label">ESPACE OPÉRATEUR</div>
        <button className={`nav-item ${page === 'dashboard' && !selectedProgramId ? 'active' : ''}`} onClick={() => { setSelectedProgramId(null); setPage('dashboard'); }}><LayoutDashboard size={18} /> Programmes</button>
        <button className={`nav-item ${page === 'import' ? 'active' : ''}`} onClick={() => { setSelectedProgramId(null); setPage('import'); }}><CloudUpload size={18} /> Nouvel import</button>
        <button className={`nav-item ${page === 'history' ? 'active' : ''}`} onClick={() => { setSelectedProgramId(null); setPage('history'); }}><History size={18} /> Historique validé</button>
        <div className="sidebar-bottom"><span className="online-dot" /> Session opérateur active</div>
      </aside>
      <section className="main-area">
        <header className="topbar">
          <div className="breadcrumb">Espace opérateur <span>/</span> {selectedProgramId ? 'Contrôle du programme' : page === 'import' ? 'Nouvel import' : page === 'history' ? 'Historique validé' : 'Programmes'}</div>
          <div className="topbar-right"><span className="today"><CalendarDays size={16} /> {formatDate(new Date().toISOString())}</span><button className="logout-button" onClick={() => void handleLogout()} aria-label="Déconnexion"><LogOut size={17} /></button></div>
        </header>
        <div className="content">
          {selectedProgramId ? (
            <>
              <div className="welcome-row review-title-row">
                <div><button className="back-button" onClick={closeProgram}><ArrowLeft size={16} /> Retour aux programmes</button><div className="eyebrow">CONTRÔLE QUALITÉ</div><h1>{programDetail ? `Programme du ${formatDate(programDetail.programDate)}` : 'Chargement du programme'}</h1><p className="subtitle">Comparez les données extraites aux images officielles avant validation.</p></div>
                {programDetail && <button className="delete-button" onClick={() => void deleteProgram(programDetail.id, programDetail.programDate)} disabled={deletingProgramId === programDetail.id || detailActionBusy}><Trash2 size={15} /> {deletingProgramId === programDetail.id ? 'Suppression…' : 'Supprimer'}</button>}
              </div>
              {error && <div className="form-error" role="alert"><AlertCircle size={16} />{error}</div>}
              {notice && <div className="notice-box"><CheckCircle2 size={18} /><p>{notice}</p></div>}
              {detailBusy || !programDetail ? <div className="empty-state">Chargement des données du programme…</div> : (
                <>
                  <div className="review-overview">
                    <div><span>État du programme</span><strong>{programDetail.status === 'VALIDATED' ? 'Validé et verrouillé' : 'En attente de contrôle'}</strong></div>
                    <div><span>Lignes contrôlées</span><strong>{reviewedCount} / {programDetail.entries.length}</strong></div>
                    <div><span>À vérifier</span><strong>{pendingCount}</strong></div>
                  </div>
                  {programDetail.status === 'REVIEW_REQUIRED' && (
                    <form className="date-editor" onSubmit={(event) => void saveProgramDate(event)}>
                      <label htmlFor="program-date">Date officielle du programme</label>
                      <input id="program-date" type="date" value={programDateDraft} onChange={(event) => setProgramDateDraft(event.target.value)} required />
                      <button className="secondary-button" type="submit" disabled={detailActionBusy}><Save size={15} /> Enregistrer la date</button>
                    </form>
                  )}
                  <div className="section-heading"><div><h2>Images sources</h2><p>Documents originaux conservés sur le serveur.</p></div></div>
                  <div className="source-grid">
                    {programDetail.batch.sources.map((source) => (
                      <article className="source-card" key={source.id}>
                        {sourceImages[source.id] ? <a href={sourceImages[source.id]} target="_blank" rel="noreferrer"><img src={sourceImages[source.id]} alt={source.originalName} /></a> : <div className="source-unavailable"><FileImage size={22} /><span>Image non disponible</span></div>}
                        <div><strong>{source.originalName}</strong><span>{formatBytes(source.size)} · SHA-256 {source.sha256.slice(0, 12)}…</span></div>
                      </article>
                    ))}
                  </div>
                  <div className="section-heading"><div><h2>Lignes du programme</h2><p>Chaque ligne doit être vérifiée et validée individuellement.</p></div></div>
                  {programDetail.entries.length === 0 ? <div className="empty-state">Aucune ligne extraite. Le programme ne peut pas être validé.</div> : (
                    <div className="entry-list">
                      {programDetail.entries.map((entry, index) => {
                        const draft = drafts[entry.id] ?? entryDraft(entry);
                        const source = programDetail.batch.sources.find((item) => item.id === entry.sourceAssetId);
                        const locked = programDetail.status !== 'REVIEW_REQUIRED';
                        return (
                          <article className="entry-card" key={entry.id}>
                            <div className="entry-card-heading"><div><span className="entry-number">LIGNE {index + 1}</span><strong>{entry.region} · {entry.city}</strong></div><span className={`review-status ${entry.reviewStatus.toLowerCase()}`}>{entry.reviewStatus === 'VALIDATED' ? 'Contrôlée' : entry.reviewStatus === 'REJECTED' ? 'Rejetée' : 'À vérifier'}</span></div>
                            <div className="entry-fields">
                              <label>Région<input value={draft.region} disabled={locked} onChange={(event) => updateDraft(entry.id, 'region', event.target.value)} required /></label>
                              <label>Ville<input value={draft.city} disabled={locked} onChange={(event) => updateDraft(entry.id, 'city', event.target.value)} required /></label>
                              <label className="field-wide">Quartier / secteur<input value={draft.sector ?? ''} disabled={locked} placeholder="Non précisé dans la source" onChange={(event) => updateDraft(entry.id, 'sector', event.target.value || null)} /></label>
                              <label>Début<input type="time" value={draft.startTime} disabled={locked} onChange={(event) => updateDraft(entry.id, 'startTime', event.target.value)} required /></label>
                              <label>Fin<input type="time" value={draft.endTime} disabled={locked} onChange={(event) => updateDraft(entry.id, 'endTime', event.target.value)} required /></label>
                              <label className="overnight-toggle"><input type="checkbox" checked={draft.endsNextDay} disabled={locked} onChange={(event) => updateDraft(entry.id, 'endsNextDay', event.target.checked)} /> Se termine le lendemain</label>
                              <label className="field-wide">Texte source / note<textarea value={draft.rawText ?? ''} disabled={locked} onChange={(event) => updateDraft(entry.id, 'rawText', event.target.value || null)} rows={2} /></label>
                            </div>
                            <div className="entry-provenance">
                              <span>{source ? `Source : ${source.originalName}` : 'Source non associée'}</span>
                              <span>Page {entry.sourcePage ?? '—'} · Ligne {entry.sourceRow ?? '—'} · Colonne {entry.sourceColumn ?? '—'}</span>
                              <span>Confiance : {entry.confidence === null ? 'non renseignée' : `${Math.round(entry.confidence * 100)} %`}</span>
                            </div>
                            {!locked && <div className="entry-actions">
                              <button className="secondary-button" onClick={() => void saveEntry(entry.id)} disabled={detailActionBusy}><Save size={14} /> Enregistrer correction</button>
                              <button className="reject-button" onClick={() => void reviewEntry(entry.id, 'REJECTED')} disabled={detailActionBusy}><X size={14} /> Rejeter</button>
                              <button className="approve-button" onClick={() => void reviewEntry(entry.id, 'VALIDATED')} disabled={detailActionBusy}><Check size={14} /> Valider la ligne</button>
                            </div>}
                          </article>
                        );
                      })}
                    </div>
                  )}
                  {programDetail.status === 'VALIDATED' && <div className="final-validation"><div><strong>Programme validé</strong><span>Le document PDF regroupe les horaires par région.</span></div><button className="primary-button" onClick={() => void downloadProgramPdf()} disabled={pdfBusy}><Download size={17} /> {pdfBusy ? 'Préparation…' : 'Télécharger le PDF'}</button></div>}
                  {programDetail.status === 'REVIEW_REQUIRED' && <div className="final-validation"><div><strong>Validation finale</strong><span>{pendingCount === 0 ? 'Toutes les lignes sont contrôlées.' : `${pendingCount} ligne(s) restent à contrôler ou à corriger.`}</span></div><button className="primary-button" onClick={() => void validateProgram()} disabled={!canValidate || detailActionBusy}><CheckCircle2 size={17} /> Valider le programme</button></div>}
                </>
              )}
            </>
          ) : page === 'import' ? (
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
              {uploadedBatchId && <div className="extract-panel"><div><strong>Images enregistrées</strong><span>Le moteur Gemini va lire les tableaux. Les résultats ne seront pas publiés sans votre contrôle.</span></div><button className="primary-button" onClick={() => void handleExtractBatch()} disabled={extractBusy}><Zap size={16} /> {extractBusy ? 'Analyse en cours…' : 'Analyser le lot avec Gemini'}</button></div>}
              {error && <div className="form-error" role="alert">{error}</div>}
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
              {notice && <div className="notice-box"><CheckCircle2 size={18} /><p>{notice}</p></div>}
              {loadingPrograms ? <div className="empty-state">Chargement des programmes…</div> : visiblePrograms.length === 0 ? (
                <div className="empty-state"><FileImage size={28} /><strong>Aucun programme pour le moment</strong><span>Importez un communiqué. Les programmes apparaîtront ici après extraction.</span><button className="primary-button" onClick={() => setPage('import')}><Plus size={17} /> Importer un communiqué</button></div>
              ) : (
                <div className="program-list">{visiblePrograms.map((program) => (
                  <article className="program-row" key={program.id}>
                    <button className="program-card program-card-button" onClick={() => openProgram(program.id)}>
                      <span className="program-icon"><FileImage size={20} /></span>
                      <span className="program-info"><strong>Programme du {formatDate(program.programDate)}</strong><span>{program._count.entries} ligne(s) · Créé le {formatDate(program.createdAt)}</span></span>
                      <span className={`status ${program.status === 'VALIDATED' ? 'green' : 'amber'}`}>{program.status === 'VALIDATED' ? 'Validé' : program.status === 'REVIEW_REQUIRED' ? 'À contrôler' : program.status}</span>
                      <span className="program-open">Ouvrir →</span>
                    </button>
                    <button className="delete-icon-button" aria-label={`Supprimer le programme du ${formatDate(program.programDate)}`} title="Supprimer le programme" onClick={() => void deleteProgram(program.id, program.programDate)} disabled={deletingProgramId === program.id}>
                      <Trash2 size={16} />
                    </button>
                  </article>
                ))}</div>
              )}
            </>
          )}
          <footer>SOCADEL SMART PLANNER <span>•</span> Données réelles, contrôlées et traçables.</footer>
        </div>
      </section>
    </main>
  );
}

export default App;
