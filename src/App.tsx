import { Activity, ArrowUpRight, CalendarDays, CloudUpload, FileCheck2, FileText, MapPin, Plus, Zap } from 'lucide-react';

const regions = [
  { name: 'Extrême-Nord', detail: 'Maroua, Mokolo, Kaélé, Kousséri…', status: 'À traiter', tone: 'amber' },
  { name: 'Nord', detail: 'Garoua, Guider, Figuil, Lagdo…', status: 'À traiter', tone: 'amber' },
];

function App() {
  return (
    <main className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#accueil" aria-label="SOCADEL Smart Planner">
          <span className="brand-mark"><Zap size={21} fill="currentColor" /></span>
          <span><strong>SOCADEL</strong><small>SMART PLANNER</small></span>
        </a>
        <div className="side-label">ESPACE DE TRAVAIL</div>
        <a className="nav-item active" href="#accueil"><Activity size={18} /> Tableau de bord</a>
        <a className="nav-item" href="#importer"><CloudUpload size={18} /> Importer un communiqué</a>
        <a className="nav-item" href="#historique"><FileText size={18} /> Historique</a>
        <div className="sidebar-bottom"><span className="online-dot" /> Espace de traitement local</div>
      </aside>

      <section className="main-area" id="accueil">
        <header className="topbar"><div className="breadcrumb">Espace de travail <span>/</span> Tableau de bord</div><div className="topbar-right"><span className="today"><CalendarDays size={16} /> 28 décembre 2026</span><div className="avatar">SP</div></div></header>
        <div className="content">
          <div className="welcome-row"><div><div className="eyebrow">CENTRE DE PILOTAGE</div><h1>Bonjour, bienvenue.</h1><p className="subtitle">Centralisez les programmes de rationnement et transformez-les en documents faciles à consulter.</p></div><button className="primary-button" onClick={() => document.getElementById('file-input')?.click()}><Plus size={18} /> Nouveau traitement</button></div>

          <section className="hero-card" id="importer"><div className="hero-copy"><span className="hero-kicker">TRAITEMENT INTELLIGENT</span><h2>Un communiqué.<br />Un programme clair.</h2><p>Importez les images SOCADEL. L'analyse intelligente prépare les données, vous les vérifiez, puis le PDF est généré.</p><button className="hero-button" onClick={() => document.getElementById('file-input')?.click()}><CloudUpload size={18} /> Importer des images <ArrowUpRight size={16} /></button><input id="file-input" type="file" accept="image/*" multiple hidden onChange={(event) => { const count = event.target.files?.length ?? 0; if (count) alert(`${count} image(s) sélectionnée(s). Le module d'analyse sera activé dans une prochaine phase.`); }} /></div><div className="hero-visual" aria-hidden="true"><div className="document-back"></div><div className="document-front"><div className="doc-head"><span className="doc-logo"><Zap size={13} fill="currentColor" /></span><span>SOCADEL <small>PROGRAMME</small></span></div><div className="doc-line wide"></div><div className="doc-line"></div><div className="doc-table"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div><div className="doc-line short"></div><div className="doc-stamp"><FileCheck2 size={17} /> À VÉRIFIER</div></div><div className="spark spark-one">✳</div><div className="spark spark-two">✦</div></div></section>

          <div className="section-heading"><div><h2>Vue d'ensemble</h2><p>Suivi des derniers traitements</p></div><span className="period-label">AUJOURD'HUI</span></div>
          <div className="stats-grid"><article className="stat-card"><div className="stat-icon blue"><FileText size={19} /></div><span className="stat-label">Communiqués importés</span><strong>0</strong><small>Aucun traitement enregistré</small></article><article className="stat-card"><div className="stat-icon green"><FileCheck2 size={19} /></div><span className="stat-label">Programmes validés</span><strong>0</strong><small>En attente de validation</small></article><article className="stat-card"><div className="stat-icon violet"><MapPin size={19} /></div><span className="stat-label">Régions couvertes</span><strong>0</strong><small>Sur les régions configurées</small></article></div>

          <div className="section-heading region-heading"><div><h2>Régions détectées</h2><p>Les régions seront ajoutées automatiquement après analyse des communiqués.</p></div></div>
          <div className="region-list">{regions.map((region) => <article className="region-card" key={region.name}><div className="region-pin"><MapPin size={19} /></div><div className="region-info"><strong>{region.name}</strong><span>{region.detail}</span></div><span className={`status ${region.tone}`}>{region.status}</span></article>)}</div>
          <footer>SOCADEL SMART PLANNER <span>•</span> Un outil de clarification des programmes de rationnement.</footer>
        </div>
      </section>
    </main>
  );
}

export default App;
