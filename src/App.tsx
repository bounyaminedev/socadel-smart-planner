import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, CalendarDays, CheckCircle2, CloudUpload,
  FileImage, FileText, History, ImagePlus, LayoutDashboard, MapPin, Plus,
  Trash2, X, Zap
} from 'lucide-react';

type Page = 'dashboard' | 'import' | 'history';
type SelectedImage = { id: string; file: File; preview: string };

const MAX_FILES = 20;
const MAX_FILE_SIZE = 15 * 1024 * 1024;

function formatBytes(bytes: number) {
  return bytes < 1024 * 1024
    ? `${(bytes / 1024).toFixed(0)} Ko`
    : `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

function App() {
  const [page, setPage] = useState<Page>('dashboard');
  const [images, setImages] = useState<SelectedImage[]>([]);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const imagesRef = useRef<SelectedImage[]>([]);

  const totalSize = useMemo(
    () => images.reduce((total, item) => total + item.file.size, 0),
    [images]
  );

  useEffect(() => () => {
    imagesRef.current.forEach((item) => URL.revokeObjectURL(item.preview));
    imagesRef.current = [];
  }, []);

  function addFiles(fileList: FileList | File[]) {
    setError('');
    const incoming = Array.from(fileList);
    const valid: SelectedImage[] = [];
    for (const file of incoming) {
      if (!file.type.startsWith('image/')) {
        setError(`« ${file.name} » n'est pas une image.`);
        continue;
      }
      if (file.size > MAX_FILE_SIZE) {
        setError(`« ${file.name} » dépasse la limite de 15 Mo.`);
        continue;
      }
      if (imagesRef.current.length + valid.length >= MAX_FILES) {
        setError(`La limite est de ${MAX_FILES} images par import.`);
        break;
      }
      valid.push({
        id: `${file.name}-${file.size}-${file.lastModified}-${Math.random()}`,
        file,
        preview: URL.createObjectURL(file)
      });
    }
    if (valid.length) {
      const next = [...imagesRef.current, ...valid];
      imagesRef.current = next;
      setImages(next);
    }
  }

  function removeImage(id: string) {
    const target = imagesRef.current.find((item) => item.id === id);
    if (target) URL.revokeObjectURL(target.preview);
    const next = imagesRef.current.filter((item) => item.id !== id);
    imagesRef.current = next;
    setImages(next);
  }

  function clearImages() {
    imagesRef.current.forEach((item) => URL.revokeObjectURL(item.preview));
    imagesRef.current = [];
    setImages([]);
    setError('');
  }

  const pageTitle = page === 'dashboard' ? 'Tableau de bord' : page === 'import' ? 'Importer un communiqué' : 'Historique';

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#accueil" onClick={(event) => { event.preventDefault(); setPage('dashboard'); }} aria-label="SOCADEL Smart Planner">
          <span className="brand-mark"><Zap size={21} fill="currentColor" /></span>
          <span><strong>SOCADEL</strong><small>SMART PLANNER</small></span>
        </a>
        <div className="side-label">ESPACE DE TRAVAIL</div>
        <button className={`nav-item ${page === 'dashboard' ? 'active' : ''}`} onClick={() => setPage('dashboard')}><LayoutDashboard size={18} /> Tableau de bord</button>
        <button className={`nav-item ${page === 'import' ? 'active' : ''}`} onClick={() => setPage('import')}><CloudUpload size={18} /> Importer un communiqué</button>
        <button className={`nav-item ${page === 'history' ? 'active' : ''}`} onClick={() => setPage('history')}><History size={18} /> Historique</button>
        <div className="sidebar-bottom"><span className="online-dot" /> Espace de traitement</div>
      </aside>

      <section className="main-area">
        <header className="topbar">
          <div className="breadcrumb">Espace de travail <span>/</span> {pageTitle}</div>
          <div className="topbar-right"><span className="today"><CalendarDays size={16} /> {new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long' }).format(new Date())}</span><div className="avatar">SP</div></div>
        </header>

        <div className="content">
          {page === 'dashboard' && <>
            <div className="welcome-row">
              <div><div className="eyebrow">CENTRE DE PILOTAGE</div><h1>Bonjour, bienvenue.</h1><p className="subtitle">Centralisez les programmes de rationnement et transformez-les en documents faciles à consulter.</p></div>
              <button className="primary-button" onClick={() => setPage('import')}><Plus size={18} /> Nouveau traitement</button>
            </div>
            <section className="hero-card">
              <div className="hero-copy"><span className="hero-kicker">TRAITEMENT DES COMMUNIQUÉS</span><h2>Un communiqué.<br />Un programme clair.</h2><p>Importez les images SOCADEL. Les informations seront extraites, vérifiées puis organisées dans un PDF.</p><button className="hero-button" onClick={() => setPage('import')}><CloudUpload size={18} /> Commencer un import <ArrowRight size={16} /></button></div>
              <div className="hero-visual" aria-hidden="true"><div className="document-back"></div><div className="document-front"><div className="doc-head"><span className="doc-logo"><Zap size={13} fill="currentColor" /></span><span>SOCADEL <small>PROGRAMME</small></span></div><div className="doc-line wide"></div><div className="doc-line"></div><div className="doc-table"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div><div className="doc-line short"></div><div className="doc-stamp"><FileText size={17} /> À VÉRIFIER</div></div></div>
            </section>
            <div className="section-heading"><div><h2>Votre espace de travail</h2><p>Les indicateurs seront alimentés par les traitements enregistrés.</p></div></div>
            <div className="stats-grid">
              <article className="stat-card"><div className="stat-icon blue"><FileImage size={19} /></div><span className="stat-label">Images en préparation</span><strong>{images.length}</strong><small>Fichiers sélectionnés dans cet espace</small></article>
              <article className="stat-card"><div className="stat-icon green"><CheckCircle2 size={19} /></div><span className="stat-label">Programmes validés</span><strong>—</strong><small>Aucun programme enregistré</small></article>
              <article className="stat-card"><div className="stat-icon violet"><MapPin size={19} /></div><span className="stat-label">Régions traitées</span><strong>—</strong><small>En attente des premiers communiqués</small></article>
            </div>
            <div className="section-heading"><div><h2>Prochaine étape</h2><p>Commencez par importer les images du communiqué officiel.</p></div></div>
            <button className="empty-action" onClick={() => setPage('import')}><ImagePlus size={20} /><span><strong>Importer des images</strong><small>Formats image · Jusqu'à {MAX_FILES} fichiers</small></span><ArrowRight size={18} /></button>
          </>}

          {page === 'import' && <>
            <div className="welcome-row"><div><div className="eyebrow">NOUVEAU TRAITEMENT</div><h1>Importer un communiqué</h1><p className="subtitle">Ajoutez les images officielles du programme de rationnement à analyser.</p></div><button className="secondary-button" onClick={() => setPage('dashboard')}><ArrowLeft size={16} /> Retour</button></div>
            <section className={`upload-zone ${dragging ? 'dragging' : ''}`} onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={(event) => { event.preventDefault(); setDragging(false); addFiles(event.dataTransfer.files); }}>
              <div className="upload-icon"><CloudUpload size={27} /></div>
              <h2>Déposez vos images ici</h2>
              <p>ou sélectionnez les fichiers depuis votre appareil</p>
              <button className="primary-button" onClick={() => inputRef.current?.click()}><ImagePlus size={17} /> Choisir des images</button>
              <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp,image/heic" multiple hidden onChange={(event) => { if (event.target.files) addFiles(event.target.files); event.target.value = ''; }} />
              <small>JPG, PNG, WEBP ou HEIC · 15 Mo maximum par image · {MAX_FILES} images maximum</small>
            </section>
            {error && <div className="form-error" role="alert"><X size={16} /> {error}</div>}
            <div className="section-heading import-list-heading"><div><h2>Fichiers sélectionnés</h2><p>{images.length} image(s) · {formatBytes(totalSize)}</p></div>{images.length > 0 && <button className="text-button" onClick={clearImages}>Tout supprimer</button>}</div>
            {images.length === 0 ? <div className="empty-state"><FileImage size={28} /><strong>Aucune image sélectionnée</strong><span>Les aperçus de vos fichiers apparaîtront ici.</span></div> : <>
              <div className="selected-grid">{images.map((item) => <article className="selected-card" key={item.id}><img src={item.preview} alt={item.file.name} /><div className="selected-meta"><strong title={item.file.name}>{item.file.name}</strong><span>{formatBytes(item.file.size)}</span></div><button className="remove-file" aria-label={`Supprimer ${item.file.name}`} onClick={() => removeImage(item.id)}><Trash2 size={16} /></button></article>)}</div>
              <div className="notice-box"><CheckCircle2 size={18} /><p><strong>Import local prêt.</strong> Les fichiers sont prévisualisés dans cette page. L'envoi au serveur et l'analyse IA seront ajoutés dans les prochaines étapes.</p></div>
            </>}
          </>}

          {page === 'history' && <>
            <div className="welcome-row"><div><div className="eyebrow">ARCHIVES</div><h1>Historique des programmes</h1><p className="subtitle">Retrouvez les communiqués importés et les programmes déjà validés.</p></div></div>
            <div className="empty-state history-empty"><History size={30} /><strong>Aucun programme archivé</strong><span>Les programmes validés apparaîtront ici après leur première génération.</span><button className="primary-button" onClick={() => setPage('import')}><Plus size={17} /> Importer un communiqué</button></div>
          </>}
          <footer>SOCADEL SMART PLANNER <span>•</span> Des programmes clairs, vérifiables et traçables.</footer>
        </div>
      </section>
    </main>
  );
}

export default App;
