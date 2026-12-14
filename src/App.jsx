import { useState, useEffect, useRef, useCallback } from "react";
import { supabase } from "./supabase";
import { LiveHost, LiveJoin, LiveSessions, Roster, LiveChampionship } from "./Live";
import { Rope } from "./TugArena";
import { tugMax, tugMoment, tugOutcome } from "./tugLogic";
import { studentJoinUrl } from "./liveUrl";
import { QuestionView } from "./QuizParts";
import { QuestionEditor, ImportPanel, LibraryLogin } from "./QuizEditor";
import { useLibrary, useSecret } from "./hooks";
import { bootAccess, leave } from "./access";
import { emptyQuestion, answerSpec, isCorrectSolo, validateQuestion } from "./quizLogic";

// ── XP SYSTEM ────────────────────────────────────────────────
const LEVELS = [
  { level: 1, name: "Apprenti Archi",   icon: "📐", xpMin: 0,    color: "#5b6472" },
  { level: 2, name: "Dessinateur",      icon: "✏️", xpMin: 500,  color: "#0e7490" },
  { level: 3, name: "Maquettiste BIM",  icon: "🏗️", xpMin: 1500, color: "#15803d" },
  { level: 4, name: "Chef de projet",   icon: "📋", xpMin: 3000, color: "#6d28d9" },
  { level: 5, name: "Maître TBAA",      icon: "👑", xpMin: 6000, color: "#a16207" },
];

const XP_GAINS = {
  kahoot_correct: 100, kahoot_win: 300,
  tug_correct: 150, tug_win: 200,
  resource_view: 20, combo_3: 50, combo_5: 150,
};

function getLevelInfo(xp) {
  let current = LEVELS[0];
  for (const l of LEVELS) { if (xp >= l.xpMin) current = l; }
  const idx = LEVELS.indexOf(current);
  const next = LEVELS[idx + 1] || null;
  const progress = next ? Math.round(((xp - current.xpMin) / (next.xpMin - current.xpMin)) * 100) : 100;
  return { current, next, progress };
}

// ── Progressions : stockées en base (une par classe), lues via la base — jamais en dur dans le site ──
function useMyProgression(){
  const [seqs,setSeqs]=useState(null);
  useEffect(()=>{
    let off=false;
    supabase.rpc("get_progression").then(({data})=>{if(!off)setSeqs(Array.isArray(data)?data:[]);});
    return()=>{off=true;};
  },[]);
  return seqs;
}

// Mode « un seul écran » du tir à la corde : le professeur saisit ses questions (aucune question d'exemple intégrée).
const blankTow=()=>[{q:"",a:""},{q:"",a:""},{q:"",a:""}];

// ── THÈME ────────────────────────────────────────────────────
// Mise en page, boutons, champs et responsive sont dans index.css.
// Ne restent ici que les couleurs calculées (niveau, classe, équipe…).
// « Encre » : même teinte qu'une couleur de la palette, assez foncée pour du
// petit texte sur fond teinté ou ivoire (contraste WCAG AA ≥ 4,5:1).
const INKS={"#a16207":"#854d0e","#15803d":"#166534","#0e7490":"#155e75","#c81e3a":"#a3152f","#5b6472":"#465060"};
const ink=c=>INKS[c]||c;
const tint=c=>`${c}1f`; // ≈ 12 % d'opacité
const edge=c=>`${c}59`; // ≈ 35 % d'opacité
const tone=c=>({background:tint(c),color:ink(c),borderColor:edge(c)});
const FILIERES={seconde:"Seconde",premiere:"Première",terminale:"Terminale"};
const newId=()=>Date.now();
const LETTRES=["A","B","C","D"];

function Logo({size=36}){
  return <svg className="brand-mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
    <rect width="64" height="64" rx="12" fill="#8c2f39"/>
    <path d="M32 11 53 25v3H11v-3z" fill="#fff"/>
    <path d="M17 31h6v15h-6zM29 31h6v15h-6zM41 31h6v15h-6z" fill="#fff"/>
    <path d="M12 49h40v5H12z" fill="#e7c873"/>
  </svg>;
}
function Badge({type,children}){
  const map={seconde:"#0e7490",premiere:"#6d28d9",terminale:"#a16207",green:"#15803d",orange:"#8c2f39",yellow:"#a16207",purple:"#6d28d9"};
  return <span className="badge" style={tone(map[type]||map.green)}>{children}</span>;
}
function Btn({onClick,color,textColor,sm,variant="primary",className="",children,style={},...rest}){
  const vars={...(color?{"--btn-bg":color}:{}),...(textColor?{"--btn-fg":textColor}:{})};
  return <button type="button" onClick={onClick} className={`btn btn-${variant}${sm?" btn-sm":""}${className?" "+className:""}`} style={{...vars,...style}} {...rest}>{children}</button>;
}
function Chip({active,color,onClick,children}){
  return <button type="button" className="chip" aria-pressed={active} onClick={onClick} style={color?{"--chip":color}:undefined}>{children}</button>;
}
function Card({children,style={},className=""}){return <div className={`card${className?" "+className:""}`} style={style}>{children}</div>;}
function SectionTitle({children,action}){
  return <div className="section-head">
    <h2 className="section-title">{children}</h2>
    {action&&<div className="section-action">{action}</div>}
  </div>;
}
// `stack` : sur petit écran, le titre passe sous la ligne « retour … compteur » (titres longs, ex. quiz en cours).
function PageHeader({icon,title,subtitle,back,small,stack,children}){
  return <header className="page-head" data-size={small?"sm":undefined} data-stack={stack?"true":undefined}>
    {back}
    {icon&&<span className="page-icon" aria-hidden="true">{icon}</span>}
    <div className="page-head-text">
      <h1 className="page-title">{title}</h1>
      {subtitle&&<p className="page-sub">{subtitle}</p>}
    </div>
    {children&&<div className="page-head-extra">{children}</div>}
  </header>;
}
function Label({htmlFor,children}){return <label className="label" htmlFor={htmlFor}>{children}</label>;}
function Callout({color="#a16207",children,style={}}){
  return <div className="callout" style={{...tone(color),"--accent":color,...style}}>{children}</div>;
}
function Avatar({name,sm}){return <div className="avatar" data-size={sm?"sm":undefined} aria-hidden="true">{name[0]}</div>;}
function XPBadge({xp,size="sm"}){
  const {current}=getLevelInfo(xp);
  return <span className="xp-badge" data-size={size} style={tone(current.color)}>
    <span aria-hidden="true">{current.icon}</span><span>{current.name}</span>
  </span>;
}
function XPBar({xp,showLabel=true}){
  const {current,next,progress}=getLevelInfo(xp);
  return <div>
    {showLabel&&<div className="xpbar-labels">
      <span className="num" style={{color:"#854d0e",fontWeight:700}}>⭐ {xp} XP</span>
      {next?<span className="muted">{next.xpMin-xp} XP → {next.icon} {next.name}</span>:<span style={{color:"#854d0e",fontWeight:600}}>👑 Niveau max !</span>}
    </div>}
    <div className="xpbar-track" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Progression vers le niveau suivant">
      <div style={{width:`${progress}%`,background:current.color}}/>
    </div>
  </div>;
}
function XPToast({gain,label,onDone}){
  useEffect(()=>{const t=setTimeout(onDone,2500);return()=>clearTimeout(t);},[]);
  return <div className="toast">
    <div style={{fontSize:"1.5rem",lineHeight:1}} aria-hidden="true">⭐</div>
    <div><div className="toast-gain num">+{gain} XP</div><div className="toast-label">{label}</div></div>
  </div>;
}
function LevelUpModal({level,onClose}){
  // Fermeture au clavier (Échap) ; le bouton reçoit le focus à l'ouverture.
  useEffect(()=>{
    const onKey=e=>{if(e.key==="Escape")onClose();};
    window.addEventListener("keydown",onKey);
    return()=>window.removeEventListener("keydown",onKey);
  },[onClose]);
  return <div className="modal-overlay">
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="levelup-title" style={{"--accent":level.color}}>
      <div className="modal-icon" aria-hidden="true">{level.icon}</div>
      <div className="overline" style={{letterSpacing:"0.14em"}}>Niveau {level.level} atteint !</div>
      <h2 id="levelup-title" className="modal-title" style={{color:ink(level.color)}}>{level.name}</h2>
      <Btn onClick={onClose} color={level.color} autoFocus>🎉 Super !</Btn>
    </div>
  </div>;
}

// ── ACCÈS : écrans d'attente, d'identification de l'élève, et d'accès refusé ──
// La connexion par code se fait sur le portail (avant le site). Ici : identité de l'élève (code personnel
// pour retrouver sa progression, ou prénom + classe) ; les droits sont vérifiés par Supabase.
function AccessScreen({children}){
  return <div className="login">
    <main className="login-card">
      <div className="login-brand">
        <Logo size={60}/>
        <h1 className="login-title">Pro<span>Lycée</span></h1>
        <div className="overline" style={{letterSpacing:"0.16em",marginTop:"0.1rem"}}>Plateforme pédagogique</div>
      </div>
      {children}
    </main>
  </div>;
}

function AccessDenied({boot}){
  const retry=async()=>{await leave();};
  return <AccessScreen>
    {boot.state==="error"
      ?<div className="alert" role="alert">{boot.message||"Connexion impossible pour le moment."}</div>
      :<div className="alert" role="alert">{boot.locked?"Trop d'essais. Réessaie dans 10 minutes.":"Ton accès a expiré ou le code a changé. Entre le nouveau code."}</div>}
    <button type="button" className="btn btn-primary btn-lg btn-block" style={{marginTop:"1rem"}} onClick={retry}>Se reconnecter →</button>
  </AccessScreen>;
}

function Identify({onDone}){
  const [mode,setMode]=useState("perso"); // perso | invite
  const [perso,setPerso]=useState("");
  const [nom,setNom]=useState("");
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");

  const submit=async()=>{
    setLoading(true);setError("");
    const {data,error:err}=await supabase.rpc("set_identity",mode==="perso"?{p_perso:perso,p_nom:"",p_classe:""}:{p_perso:"",p_nom:nom,p_classe:""});
    setLoading(false);
    if(err){setError(err.message);return;}
    if(!data?.ok){setError(data?.error||"Identification impossible");return;}
    onDone(data);
  };

  return <AccessScreen>
    <div className="seg" role="group" aria-label="Identification">
      {[["perso","🔑 J'ai mon code perso"],["invite","👤 Je n'ai pas de code"]].map(([m,l])=>(
        <button type="button" key={m} aria-pressed={mode===m} onClick={()=>{setMode(m);setError("");}}>{l}</button>
      ))}
    </div>
    <form noValidate onSubmit={e=>{e.preventDefault();submit();}}>
      {mode==="perso"?(
        <div className="form-row">
          <Label htmlFor="id-perso">Ton code personnel</Label>
          <input id="id-perso" className="field" autoComplete="off" autoCapitalize="characters" spellCheck="false" maxLength={8} placeholder="4 caractères donnés par ton prof" value={perso} onChange={e=>setPerso(e.target.value)}/>
          <div className="hint">Il permet de retrouver ta progression (XP) sur tous tes appareils.</div>
        </div>
      ):(<>
        <div className="form-row">
          <Label htmlFor="id-nom">Ton prénom</Label>
          <input id="id-nom" className="field" autoComplete="given-name" placeholder="Ex : Amara" maxLength={20} value={nom} onChange={e=>setNom(e.target.value)}/>
        </div>
        <div className="hint">Sans code personnel, tu accèdes seulement aux activités ouvertes à tous : ta classe est donnée par ton code personnel, pas par un choix.</div>
      </>)}
      {error&&<div className="alert" role="alert">{error}</div>}
      <button type="submit" disabled={loading||(mode==="perso"?!perso.trim():!nom.trim())} className="btn btn-primary btn-lg btn-block">{loading?"⏳ Chargement...":"Continuer →"}</button>
    </form>
    <div className="login-foot"><button type="button" className="link-btn" onClick={()=>leave()}>Changer de code d'accès</button></div>
  </AccessScreen>;
}

// Pages accessibles à un élève (le reste est réservé au professeur ; la base le vérifie aussi)
const STUDENT_PANELS=["dashboard","classes","join","results","championship"];

function userFrom(a){
  if(!a) return null;
  if(a.role==="prof") return {role:"prof",name:"M. Khadim"};
  if(!a.identified) return null;
  return {role:"eleve",name:a.nom,classe:a.classe||null,xp:a.xp||0,roster:!!a.roster};
}

// ── SIDEBAR ───────────────────────────────────────────────────
// ≥ 900 px : colonne fixe. En dessous : panneau repliable ouvert par le bouton « Menu » de l'en-tête.
function Sidebar({active,setActive,user,open,onClose,onLogout}){
  const items=user.role==="prof"?[
    {id:"dashboard",icon:"🏠",label:"Tableau de bord"},
    {id:"classes",icon:"📚",label:"Mes Classes"},
    {id:"notes",icon:"📊",label:"Notes & Suivi"},
    {id:"roster",icon:"🧑‍🎓",label:"Élèves & codes"},
    null,
    {id:"kahoot",icon:"🎮",label:"QCM"},
    {id:"tugofwar",icon:"🎯",label:"Tir à la corde"},
    {id:"championship",icon:"🏆",label:"Championnat"},
    null,
    {id:"moodle",icon:"🎓",label:"Éléa / Moodle"},
  ]:[
    {id:"dashboard",icon:"🏠",label:"Accueil"},
    {id:"classes",icon:"📚",label:"Mes activités"},
    {id:"join",icon:"🎮",label:"Rejoindre une partie"},
    {id:"results",icon:"📈",label:"Mes résultats"},
    {id:"championship",icon:"🏆",label:"Classement de ma classe"},
  ];
  const groups=["Jeux","Progression","Ressources"];
  return <>
    <nav id="menu-principal" className="app-sidebar" data-open={open?"true":"false"} aria-label="Navigation principale">
      <div className="overline nav-group">Pédagogie</div>
      {items.map((item,i)=>item===null?(
        <div key={i} role="presentation">
          <div className="nav-sep"/>
          <div className="overline nav-group">{groups[items.slice(0,i).filter(x=>x===null).length]}</div>
        </div>
      ):(
        <button type="button" key={item.id} className="nav-item" aria-current={active===item.id?"page":undefined} onClick={()=>{setActive(item.id);onClose();}}>
          <span className="nav-icon" aria-hidden="true">{item.icon}</span>
          {item.label}
          
        </button>
      ))}
      <div className="sidebar-account">
        <div className="sidebar-user">{user.role==="prof"?"👨‍🏫":"👨‍🎓"} {user.name}</div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onLogout}>Déconnexion</button>
      </div>
    </nav>
    {open&&<div className="menu-backdrop" onClick={onClose} aria-hidden="true"/>}
  </>;
}

// ── XP PAGE ───────────────────────────────────────────────────
function XPPage({user,embedded}){
  const xp=user.xp||0;
  const {current}=getLevelInfo(xp);
  return <div>
    {!embedded&&<PageHeader icon="⭐" title="Mon XP" subtitle="Niveaux et gains"/>}
    <section className="hero">
      <div className="hero-top">
        <div className="level-tile" style={{borderColor:edge(current.color)}} aria-hidden="true">{current.icon}</div>
        <div className="hero-id">
          <div className="overline">Niveau {current.level}</div>
          <div className="hero-name" style={{color:ink(current.color)}}>{current.name}</div>
        </div>
        <div className="hero-xp">
          <div className="hero-xp-val num">{xp}</div>
          <div className="overline">XP total</div>
        </div>
      </div>
      <XPBar xp={xp}/>
    </section>

    <Card style={{marginBottom:"1.5rem"}}>
      <SectionTitle>🗺️ Parcours de progression</SectionTitle>
      <div style={{display:"flex",flexDirection:"column",gap:"0.6rem"}}>
        {LEVELS.map((lvl,i)=>{
          const unlocked=xp>=lvl.xpMin;
          const isCurrent=current.level===lvl.level;
          return <div key={i} className="level-row" data-state={isCurrent?"current":unlocked?"done":"locked"} style={isCurrent?{background:tint(lvl.color),borderColor:edge(lvl.color)}:undefined}>
            <div className="level-tile" data-size="sm" style={unlocked?{borderColor:edge(lvl.color)}:undefined} aria-hidden="true">{lvl.icon}</div>
            <div style={{flex:1,minWidth:0}}>
              <div style={{display:"flex",alignItems:"center",gap:"0.5rem",flexWrap:"wrap"}}>
                <span className="level-name" style={{color:unlocked?ink(lvl.color):"#5b6472"}}>{lvl.name}</span>
                {isCurrent&&<span className="badge" style={{background:"#fff",color:ink(lvl.color),borderColor:edge(lvl.color)}}>Actuel</span>}
              </div>
              <div className="level-meta">Niveau {lvl.level} · {lvl.xpMin} XP requis</div>
            </div>
            {unlocked?<div className="level-check" role="img" aria-label="Niveau atteint">✓</div>:<div className="level-missing">🔒 {lvl.xpMin-xp} XP manquants</div>}
          </div>;
        })}
      </div>
    </Card>

    <Card style={{marginBottom:"1.5rem"}}>
      <SectionTitle>💡 Comment gagner des XP</SectionTitle>
      <div className="grid-auto" style={{"--min":"250px",gap:"0.6rem"}}>
        {[["🎮","QCM — bonne réponse","+100 XP","#0e7490"],["🏆","QCM — victoire finale","+300 XP","#a16207"],["🎯","Tir à la corde — bonne réponse","+150 XP","#8c2f39"],["💪","Tir à la corde — victoire","+200 XP","#c81e3a"],["📖","Consulter une ressource","+20 XP","#15803d"],["🔥","Combo 3 bonnes réponses","+50 XP","#6d28d9"],["⚡","Combo 5 bonnes réponses","+150 XP","#6d28d9"]].map(([icon,label,gain,col])=>(
          <div key={label} className="gain">
            <span style={{fontSize:"1.2rem"}} aria-hidden="true">{icon}</span>
            <div className="gain-label">{label}</div>
            <span className="badge num" style={{background:"#fff",color:ink(col),borderColor:edge(col)}}>{gain}</span>
          </div>
        ))}
      </div>
    </Card>

  </div>;
}

const CLASS_META={
  seconde:{label:"Tronc commun",title:"Seconde",sub:"Seconde famille des métiers du bâtiment",icon:"🏛️",color:"#0e7490"},
  premiere:{label:"Bac Pro",title:"1ère TBAA",sub:"Technicien du Bâtiment — Option Assistant en Architecture",icon:"📐",color:"#6d28d9"},
  terminale:{label:"Bac Pro",title:"Terminale TBAA",sub:"Technicien du Bâtiment — Option Assistant en Architecture",icon:"🏗️",color:"#a16207"},
};
const STATUS_LABELS={ok:"Disponible",wip:"En cours",soon:"Bientôt"};

// Progression d'une classe (lecture) : accordéon des séquences
function SequenceList({seqs,color,onView}){
  const [open,setOpen]=useState(null);
  if(seqs===null) return <Card><div role="status" style={{textAlign:"center",color:"#5b6472",padding:"1.5rem"}}>⏳ Chargement…</div></Card>;
  if(seqs.length===0) return <Card><p className="hint">Aucune progression publiée pour cette classe pour le moment.</p></Card>;
  return <>{seqs.map((seq,i)=>(
    <div key={i} className="acc">
      <button type="button" className="acc-head" aria-expanded={open===i} onClick={()=>setOpen(open===i?null:i)}>
        <span className="acc-num num" style={{color:ink(color)}}>{seq.num}</span>
        <span className="acc-text"><span className="acc-title">{seq.title}</span><span className="acc-meta">📅 {seq.periode} · {seq.semaines}</span></span>
        <span className="acc-chevron" aria-hidden="true">▶</span>
      </button>
      {open===i&&<div className="acc-body">
        {(seq.resources||[]).map((r,j)=>(
          <div key={j} className="res" onClick={()=>{if(r.s==="ok"&&onView)onView();}}>
            <span className="res-icon" aria-hidden="true">{r.icon}</span>
            <span className="res-name">{r.name}</span>
            {r.s==="ok"&&onView&&<span className="res-xp">+{XP_GAINS.resource_view} XP</span>}
            <span className="badge" style={tone(r.s==="ok"?"#15803d":r.s==="wip"?"#8c2f39":"#5b6472")}>{STATUS_LABELS[r.s]||"Bientôt"}</span>
          </div>
        ))}
      </div>}
    </div>
  ))}</>;
}

// Page professeur : modifier la progression d'une classe (enregistrée en base)
function ProgressionEditor({initial,saving,error,onSave,onCancel}){
  const [seqs,setSeqs]=useState(()=>JSON.parse(JSON.stringify(initial)));
  const setSeq=(i,patch)=>setSeqs(a=>a.map((x,k)=>k===i?{...x,...patch}:x));
  const setRes=(i,j,patch)=>setSeqs(a=>a.map((x,k)=>k===i?{...x,resources:x.resources.map((r,l)=>l===j?{...r,...patch}:r)}:x));
  const addSeq=()=>setSeqs(a=>[...a,{num:String(a.length+1).padStart(2,"0"),title:"",periode:"",semaines:"",resources:[]}]);
  const move=(i,d)=>setSeqs(a=>{const b=[...a];const k=i+d;if(k<0||k>=b.length)return a;[b[i],b[k]]=[b[k],b[i]];return b;});
  const valid=seqs.every(x=>x.title.trim());
  return <div>
    {seqs.map((seq,i)=>(
      <Card key={i} style={{marginBottom:"0.8rem"}}>
        <div className="grid-auto" style={{"--min":"150px",gap:"0.5rem"}}>
          <input className="field" aria-label={`Numéro de la séquence ${i+1}`} placeholder="N°" value={seq.num} onChange={e=>setSeq(i,{num:e.target.value})}/>
          <input className="field" aria-label={`Titre de la séquence ${i+1}`} placeholder="Titre" value={seq.title} onChange={e=>setSeq(i,{title:e.target.value})}/>
          <input className="field" aria-label={`Période de la séquence ${i+1}`} placeholder="Période" value={seq.periode} onChange={e=>setSeq(i,{periode:e.target.value})}/>
          <input className="field" aria-label={`Semaines de la séquence ${i+1}`} placeholder="Semaines" value={seq.semaines} onChange={e=>setSeq(i,{semaines:e.target.value})}/>
        </div>
        {(seq.resources||[]).map((r,j)=>(
          <div key={j} className="btn-row" style={{marginTop:"0.5rem"}}>
            <input className="field" style={{maxWidth:70}} aria-label="Icône" value={r.icon} onChange={e=>setRes(i,j,{icon:e.target.value})}/>
            <input className="field" style={{flex:"1 1 220px"}} aria-label={`Ressource ${j+1} de la séquence ${i+1}`} placeholder="Ressource" value={r.name} onChange={e=>setRes(i,j,{name:e.target.value})}/>
            <select className="field" style={{maxWidth:140}} aria-label="Statut" value={r.s||"soon"} onChange={e=>setRes(i,j,{s:e.target.value})}>
              <option value="ok">Disponible</option><option value="wip">En cours</option><option value="soon">Bientôt</option>
            </select>
            <Btn sm variant="secondary" aria-label="Retirer la ressource" onClick={()=>setSeq(i,{resources:seq.resources.filter((_,l)=>l!==j)})}>✕</Btn>
          </div>
        ))}
        <div className="btn-row" style={{marginTop:"0.6rem"}}>
          <Btn sm variant="secondary" onClick={()=>setSeq(i,{resources:[...(seq.resources||[]),{icon:"📋",name:"",s:"soon"}]})}>+ Ressource</Btn>
          <Btn sm variant="secondary" aria-label="Monter" onClick={()=>move(i,-1)}>↑</Btn>
          <Btn sm variant="secondary" aria-label="Descendre" onClick={()=>move(i,1)}>↓</Btn>
          <Btn sm variant="secondary" onClick={()=>setSeqs(a=>a.filter((_,k)=>k!==i))}>🗑 Supprimer la séquence</Btn>
        </div>
      </Card>
    ))}
    {error&&<div className="alert" role="alert">{error}</div>}
    <div className="btn-row">
      <Btn variant="secondary" onClick={addSeq}>+ Séquence</Btn>
      <Btn disabled={saving||!valid} onClick={()=>onSave(seqs.map(x=>({...x,resources:(x.resources||[]).filter(r=>r.name.trim())})))}>{saving?"⏳ Enregistrement…":"💾 Enregistrer"}</Btn>
      <Btn variant="secondary" onClick={onCancel}>Annuler</Btn>
    </div>
    {!valid&&<p className="hint">Chaque séquence doit avoir un titre.</p>}
  </div>;
}

// ── DASHBOARD ─────────────────────────────────────────────────
function Dashboard({user}){
  return user.role==="eleve"?<StudentDashboard user={user}/>:<ProfDashboard user={user}/>;
}

// Espace élève : sa classe, ses points, ses activités — rien d'autre
function StudentDashboard({user}){
  const seqs=useMyProgression();
  const xp=user.xp||0;
  const {current}=getLevelInfo(xp);
  const m=CLASS_META[user.classe];
  return <div>
    <section className="hero">
      <div className="hero-top">
        <div className="level-tile" style={{borderColor:edge(current.color)}} aria-hidden="true">{current.icon}</div>
        <div className="hero-id">
          <h1 className="hero-name">{user.name}</h1>
          <div className="hero-sub">{m?`${m.icon} ${m.title}`:"Sans classe"}</div>
          <div className="hero-badges"><XPBadge xp={xp} size="lg"/></div>
        </div>
        <div className="hero-xp">
          <div className="hero-xp-val num">{xp}</div>
          <div className="overline">XP total</div>
        </div>
      </div>
      <XPBar xp={xp}/>
    </section>
    <Card style={{marginBottom:"1rem"}}>
      <SectionTitle>🎮 Activités</SectionTitle>
      <p className="hint">Quand ton prof lance une partie, rejoins-la avec le code ou le lien qu'il te donne.</p>
      <p className="hint">Les XP sont crédités à la fin des parties corrigées. Consulter une ressource ne rapporte pas d'XP.</p>
      <a className="btn btn-primary" href="/jouer">🎮 Rejoindre une partie</a>
    </Card>
    {!m&&<div className="banner" data-tone="neutral" role="status">Ta classe est déterminée par ton code personnel (donné par ton prof). Sans code personnel, tu accèdes seulement aux activités ouvertes à tous.</div>}
    {m&&<Card>
      <SectionTitle>📚 Ma progression</SectionTitle>
      <SequenceList seqs={seqs} color={m.color}/>
    </Card>}
  </div>;
}

// Tableau de bord professeur : chiffres réels de ses listes
function ProfDashboard({user}){
  const [secret]=useSecret();
  const [roster,setRoster]=useState(null);
  const [nbQuiz,setNbQuiz]=useState(null);
  useEffect(()=>{
    let off=false;
    (async()=>{
      const [r,q]=await Promise.all([supabase.rpc("host_roster_list",{p_secret:secret.trim()}),supabase.rpc("host_quiz_list",{p_secret:secret.trim()})]);
      if(off)return;
      setRoster(r.data||[]);setNbQuiz(q.data?q.data.length:0);
    })();
    return()=>{off=true;};
  },[secret]);
  const list=roster||[];
  const byClasse=Object.keys(CLASS_META).map(k=>[k,list.filter(x=>x.classe===k).length]);
  const top=[...list].sort((a,b)=>(b.xp||0)-(a.xp||0)).filter(x=>(x.xp||0)>0).slice(0,3);
  return <div>
    <PageHeader icon="🏠" title="Tableau de bord" subtitle={`Bienvenue, ${user.name}`}/>
    <div className="stats">
      {[[byClasse.filter(([,n])=>n>0).length,"#0e7490","Classes avec élèves"],[list.length,"#15803d","Élèves dans la liste"],[nbQuiz??"…","#8c2f39","Quiz enregistrés"]].map(([v,col,label])=>(
        <Card key={label} className="stat"><div className="stat-val" style={{color:col}}>{roster===null?"…":v}</div><div className="overline stat-label">{label}</div></Card>
      ))}
    </div>
    <div className="grid-auto" style={{"--min":"280px"}}>
      <Card>
        <SectionTitle>👥 Élèves par classe</SectionTitle>
        {byClasse.map(([k,n])=>(
          <div key={k} className="score-row"><span className="score-name">{CLASS_META[k].icon} {CLASS_META[k].title}</span><span className="score-pts num">{n}</span></div>
        ))}
        {roster!==null&&list.length===0&&<p className="hint">Ajoute tes élèves dans « Élèves &amp; codes » : rien n'est affiché tant que la liste est vide.</p>}
      </Card>
      <Card>
        <SectionTitle>⭐ Top XP élèves</SectionTitle>
        {top.length===0&&<p className="hint">Aucun XP gagné pour le moment.</p>}
        {top.map((st,i)=>(
          <div key={st.id} className="rank-row">
            <div className="rank-pos">{i===0?"🥇":i===1?"🥈":"🥉"}</div>
            <Avatar name={st.nom} sm/>
            <div className="rank-who"><div className="rank-name">{st.nom}</div><XPBadge xp={st.xp}/></div>
            <div className="rank-xp num">{st.xp}</div>
          </div>
        ))}
      </Card>
    </div>
  </div>;
}

// ── CLASSES ───────────────────────────────────────────────────
function Classes({user}){
  return user.role==="prof"?<ClassesProf/>:<ClassesEleve user={user}/>;
}

// Élève : sa classe uniquement (la base ne renvoie que celle-là)
function ClassesEleve({user}){
  const seqs=useMyProgression();
  const m=CLASS_META[user.classe];
  if(!m) return <div><PageHeader icon="📚" title="Ma classe" subtitle="Progression annuelle"/><div className="banner" data-tone="neutral" role="status">Ta classe est déterminée par ton code personnel. Demande-le à ton prof : sans lui, aucune progression n'est affichée.</div></div>;
  return <div>
    <PageHeader icon={m.icon} title={m.title} subtitle="Progression annuelle"/>
    <SequenceList seqs={seqs} color={m.color}/>
  </div>;
}

// Professeur : toutes ses classes, avec modification
function ClassesProf(){
  const [secret]=useSecret();
  const [all,setAll]=useState(null);
  const [selected,setSelected]=useState(null);
  const [editing,setEditing]=useState(false);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const load=useCallback(async()=>{
    const {data,error:e}=await supabase.rpc("host_progression_all",{p_secret:secret.trim()});
    if(e){setError(e.message);setAll({});}else setAll(data||{});
  },[secret]);
  useEffect(()=>{const t=setTimeout(load,0);return()=>clearTimeout(t);},[load]);
  useEffect(()=>{window.scrollTo(0,0);},[selected]);
  const save=async(seqs)=>{
    setSaving(true);setError("");
    const {error:e}=await supabase.rpc("host_progression_save",{p_secret:secret.trim(),p_classe:selected,p_sequences:seqs});
    setSaving(false);
    if(e){setError(e.message);return;}
    setEditing(false);load();
  };
  if(all===null) return <Card><div role="status" style={{textAlign:"center",color:"#5b6472",padding:"2rem"}}>⏳ Chargement…</div></Card>;
  if(selected){
    const m=CLASS_META[selected];const seqs=all[selected]||[];
    return <div>
      <PageHeader small icon={m.icon} title={m.title} subtitle="Progression annuelle" back={<Btn onClick={()=>{setSelected(null);setEditing(false);}} variant="secondary" sm>← Retour</Btn>}>
        {!editing&&<Btn sm onClick={()=>{setEditing(true);setError("");}}>✏️ Modifier</Btn>}
      </PageHeader>
      {editing
        ?<ProgressionEditor initial={seqs} saving={saving} error={error} onSave={save} onCancel={()=>setEditing(false)}/>
        :<><SequenceList seqs={seqs} color={m.color}/>{error&&<div className="alert" role="alert">{error}</div>}</>}
    </div>;
  }
  return <div>
    <PageHeader icon="📚" title="Mes Classes" subtitle="Progressions pédagogiques annuelles"/>
    {error&&<div className="alert" role="alert">{error}</div>}
    <div className="grid-auto" style={{"--min":"220px",gap:"1.2rem"}}>
      {Object.entries(CLASS_META).map(([k,m])=>(
        <div key={k} onClick={()=>setSelected(k)} className="class-card card-accent" style={{"--accent":m.color}}>
          <div className="class-card-head">
            <Badge type={k}>{m.label}</Badge>
            <div className="class-card-icon" aria-hidden="true">{m.icon}</div>
            <h2 className="class-card-title">{m.title}</h2>
            <div className="page-sub">{m.sub}</div>
          </div>
          <div className="class-card-foot">
            <div className="hint" style={{marginBottom:"0.8rem"}}>{(all[k]||[]).length} séquence{(all[k]||[]).length>1?"s":""}</div>
            <Btn style={{width:"100%"}}>Voir la progression →</Btn>
          </div>
        </div>
      ))}
    </div>
  </div>;
}

// ── Tentatives (partie jouée par un élève) : même tableau côté élève et côté prof ──
const fmtDate=d=>d?new Date(d).toLocaleString("fr-FR",{day:"2-digit",month:"2-digit",year:"2-digit",hour:"2-digit",minute:"2-digit"}):"";
const KIND_LABEL={qcm:"QCM",tir:"Tir à la corde"};
function AttemptsTable({rows,showStudent}){
  const headers=["Activité","Date",...(showStudent?["Élève","Classe"]:[]),"Bonnes réponses","Score","État"];
  return <div className="table-wrap" tabIndex={0} role="region" aria-label="Tentatives">
    <table className="table">
      <thead><tr>{headers.map(h=><th key={h} scope="col" className={h==="Score"?"r":undefined}>{h}</th>)}</tr></thead>
      <tbody>
        {rows.map((r,i)=><tr key={`${r.game_id}-${r.roster_id||r.nom}-${i}`}>
          <td className="cell-name" title={r.titre}>{r.titre} <span className="hint">· {KIND_LABEL[r.kind]||r.kind}</span></td>
          <td>{fmtDate(r.created_at)}</td>
          {showStudent&&<td>{r.nom}</td>}
          {showStudent&&<td>{CLASS_META[r.classe]?CLASS_META[r.classe].title:(r.classe||"Ouvert à tous")}</td>}
          <td className="num">{r.kind==="tir"?`${r.bonnes} / ${r.repondues}`:`${r.bonnes} / ${r.total}`}</td>
          <td className="r num" style={{fontWeight:700}}>{r.points}</td>
          <td>{r.terminee?"Terminée":"Non terminée"}</td>
        </tr>)}
        {rows.length===0&&<tr><td colSpan={headers.length} style={{textAlign:"center",color:"#5b6472",padding:"1.5rem 0.8rem",whiteSpace:"normal"}}>Pas encore de résultat.</td></tr>}
      </tbody>
    </table>
  </div>;
}

// Espace élève : rejoindre une partie avec un code PIN (ordinateur ou téléphone), sans QR code
function RejoindrePartie(){
  const [pin,setPin]=useState("");
  const clean=pin.replace(/\D/g,"").slice(0,6);
  const go=e=>{e.preventDefault();if(clean.length===6)window.location.href=studentJoinUrl(clean,window.location.origin);};
  return <div>
    <PageHeader icon="🎮" title="Rejoindre une partie" subtitle="Avec le code à 6 chiffres affiché par ton prof"/>
    <Card>
      <form onSubmit={go} className="join-pin-form">
        <label htmlFor="pin-partie" className="overline">Code de la partie (PIN)</label>
        <input id="pin-partie" className="input" inputMode="numeric" autoComplete="off" placeholder="123456" value={clean} onChange={e=>setPin(e.target.value)} style={{fontSize:"1.6rem",letterSpacing:"0.25em",textAlign:"center",maxWidth:"14rem"}}/>
        <div style={{marginTop:"0.8rem"}}><button type="submit" className="btn btn-primary btn-lg" disabled={clean.length!==6}>Rejoindre →</button></div>
      </form>
      <p className="hint" style={{marginTop:"1rem"}}>Tu peux aussi ouvrir le lien donné par ton prof (ENT) ou scanner son QR code : le PIN est alors déjà rempli. Ton code personnel te rattache à ta classe ; le PIN seul ne donne pas accès aux parties d'une autre classe.</p>
    </Card>
  </div>;
}

// Espace élève : ses propres tentatives et son XP (jamais celles des autres)
function MesResultats({user}){
  const [rows,setRows]=useState(null);
  const [error,setError]=useState("");
  useEffect(()=>{
    let off=false;
    supabase.rpc("mes_resultats").then(({data,error:e})=>{
      if(off)return;
      if(e)setError("Impossible de charger tes résultats.");
      setRows(data||[]);
    });
    return()=>{off=true;};
  },[]);
  return <div>
    <PageHeader icon="📈" title="Mes résultats" subtitle="Tes parties et ton XP"/>
    {error&&<div className="alert" role="alert">{error}</div>}
    {!user.roster&&<div className="banner" data-tone="neutral" role="status">Sans code personnel, tes parties ne peuvent pas être rattachées à ton nom : saisis ton code personnel à la connexion pour retrouver tes résultats.</div>}
    <Card style={{marginBottom:"1.2rem"}}>
      <SectionTitle>🎮 Mes parties</SectionTitle>
      {rows===null?<p className="hint">⏳ Chargement…</p>:<AttemptsTable rows={rows}/>}
    </Card>
    <XPPage user={user} embedded/>
  </div>;
}

// ── NOTES ─────────────────────────────────────────────────────
function Notes(){
  const [filter,setFilter]=useState("all");
  const [students,setStudents]=useState([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [secret]=useSecret();
  const [view,setView]=useState("eleves");
  const [attempts,setAttempts]=useState(null);
  useEffect(()=>{
    let off=false;
    supabase.rpc("host_roster_list",{p_secret:secret.trim()}).then(({data,error:e})=>{
      if(off)return;
      if(e)setError(e.message);
      else setStudents([...(data||[])].sort((a,b)=>(b.xp||0)-(a.xp||0)));
      setLoading(false);
    });
    supabase.rpc("host_attempts",{p_secret:secret.trim()}).then(({data,error:e})=>{
      if(off)return;
      if(e)setError(e.message);else setAttempts(data||[]);
    });
    return()=>{off=true;};
  },[secret]);
  const filtered=filter==="all"?students:students.filter(st=>st.classe===filter);
  const headers=["Élève","Classe","XP","Niveau"];

  return <div>
    <PageHeader icon="📊" title="Notes & Suivi" subtitle={students.length>0?`${students.length} élèves de la liste de classe`:"Liste de classe vide"}/>
    <div className="chip-row" role="group" aria-label="Filtrer par classe" style={{marginBottom:"1.2rem"}}>
      {[["all","Tous","#8c2f39"],["seconde","🏛️ Seconde","#0e7490"],["premiere","📐 1ère TBAA","#6d28d9"],["terminale","🏗️ Terminale TBAA","#a16207"]].map(([f,label,col])=>(
        <Chip key={f} active={filter===f} color={col} onClick={()=>setFilter(f)}>{label}</Chip>
      ))}
    </div>
    <div className="chip-row" role="group" aria-label="Type de suivi" style={{marginBottom:"1rem"}}>
      <Chip active={view==="eleves"} color="#8c2f39" onClick={()=>setView("eleves")}>Suivi XP des élèves</Chip>
      <Chip active={view==="tentatives"} color="#8c2f39" onClick={()=>setView("tentatives")}>Tentatives (parties jouées)</Chip>
    </div>
    {error&&<div className="alert" role="alert">{error}</div>}
    {view==="tentatives"?<Card>
      <p className="hint">Une ligne par élève et par partie. Le score vient de la partie ; l'XP est cumulé sur la fiche de l'élève (onglet « Suivi XP des élèves ») et n'est pas rattaché à une tentative. Pas de note sur 20 : aucune n'est enregistrée.</p>
      {attempts===null?<p className="hint">⏳ Chargement…</p>:<AttemptsTable rows={filter==="all"?attempts:attempts.filter(a=>a.classe===filter)} showStudent/>}
      {attempts&&attempts.some(a=>!a.terminee)&&<p className="hint">« Non terminée » : la partie n'a pas été menée au bout ou l'élève n'a pas répondu à toutes les questions.</p>}
    </Card>:loading?<Card><div role="status" style={{textAlign:"center",color:"#5b6472",padding:"2rem"}}>⏳ Chargement des élèves...</div></Card>:(
      <Card>
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Tableau des notes et du suivi">
          <table className="table">
            <thead><tr>{headers.map(h=>(<th key={h} scope="col" className={h==="XP"?"r":undefined}>{h}</th>))}</tr></thead>
            <tbody>
              {filtered.map(st=>{
                const xp=st.xp||0;
                const {current}=getLevelInfo(xp);
                return <tr key={st.id}>
                  <td className="cell-name" title={st.nom}>{st.nom}</td>
                  <td>{CLASS_META[st.classe]?`${CLASS_META[st.classe].icon} ${CLASS_META[st.classe].title}`:st.classe}</td>
                  <td className="r num" style={{color:"#854d0e",fontWeight:700}}>{xp}</td>
                  <td><span style={{color:ink(current.color),fontWeight:700}}>{current.icon} {current.name}</span></td>
                </tr>;
              })}
              {filtered.length===0&&<tr><td colSpan={headers.length} style={{textAlign:"center",color:"#5b6472",padding:"1.5rem 0.8rem",whiteSpace:"normal"}}>Aucun élève dans cette classe pour le moment.</td></tr>}
            </tbody>
          </table>
        </div>
      </Card>
    )}
  </div>;
}

// ── Bibliothèque de quiz : recherche, filtre de classe, doublons signalés, archivage réversible ──
const normTitle=t=>(t||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/\s+/g," ").trim();
function QuizList({lib,extras,actions,emptyHint}){
  const [q,setQ]=useState("");
  const [cl,setCl]=useState("all");
  const [showArch,setShowArch]=useState(false);
  const saved=lib.items||[];
  const active=saved.filter(x=>!x.archived);
  const nbArch=saved.length-active.length;
  const dup={};
  active.forEach(x=>{const k=normTitle(x.title);dup[k]=(dup[k]||0)+1;});
  const match=x=>(cl==="all"||x.filiere===cl)&&(!q.trim()||normTitle(`${x.title} ${x.theme||""}`).includes(normTitle(q)));
  const shown=(showArch?saved:active).filter(match);
  const ex=(extras||[]).filter(match);
  const row=(x,example)=>(
    <Card key={x.id} className="quiz-row">
      <div className="quiz-row-text">
        <div className="quiz-row-title">{x.title}{x.archived&&<span className="hint"> · archivé</span>}</div>
        <div className="quiz-row-meta"><Badge type={x.filiere}>{x.filiere==="seconde"?"🏛️ Seconde":x.filiere==="premiere"?"📐 1ère TBAA":"🏗️ Terminale TBAA"}</Badge><span>{x.questions.length} question{x.questions.length>1?"s":""}</span>{example&&<span className="hint">· exemple intégré, non enregistré</span>}{!example&&!x.archived&&dup[normTitle(x.title)]>1&&<span className="hint" style={{color:"#a16207"}}>⚠ même titre que {dup[normTitle(x.title)]-1} autre{dup[normTitle(x.title)]>2?"s":""} : compare avant d'archiver</span>}</div>
      </div>
      <div className="btn-row">
        {actions(x)}
        {x.saved&&<Btn sm variant="secondary" onClick={async()=>{try{if(x.archived||window.confirm(`Archiver « ${x.title} » ? Il sera masqué mais pas supprimé (réversible).`))await lib.archive(x.id,!x.archived);}catch{window.alert("Archivage impossible.");}}} aria-label={`${x.archived?"Restaurer":"Archiver"} ${x.title}`}>{x.archived?"↩ Restaurer":"🗄 Archiver"}</Btn>}
      </div>
    </Card>
  );
  return <div>
    <div className="card" style={{marginBottom:"0.8rem"}}>
      <input className="input" type="search" placeholder="Rechercher un titre ou un thème" aria-label="Rechercher un quiz" value={q} onChange={e=>setQ(e.target.value)}/>
      <div className="chip-row" role="group" aria-label="Filtrer par classe" style={{marginTop:"0.6rem"}}>
        {[["all","Toutes"],["seconde","🏛️ Seconde"],["premiere","📐 1ère TBAA"],["terminale","🏗️ Terminale TBAA"]].map(([f,l])=><Chip key={f} active={cl===f} color="#8c2f39" onClick={()=>setCl(f)}>{l}</Chip>)}
      </div>
      <p className="hint" style={{marginTop:"0.5rem"}}>{lib.ready?`${shown.length} quiz affiché${shown.length>1?"s":""} sur ${saved.length} enregistré${saved.length>1?"s":""} dans ta bibliothèque`:"Connecte ta bibliothèque pour voir tes quiz enregistrés"}{(extras||[]).length>0?` · + ${(extras||[]).length} exemple${(extras||[]).length>1?"s":""} intégré${(extras||[]).length>1?"s":""} (non enregistré${(extras||[]).length>1?"s":""})`:""}.{nbArch>0&&<> <button type="button" className="link-btn" onClick={()=>setShowArch(v=>!v)}>{showArch?"Masquer":"Afficher"} les {nbArch} archivé{nbArch>1?"s":""}</button></>}</p>
    </div>
    {shown.map(x=>row(x,false))}
    {ex.length>0&&<><div className="overline" style={{margin:"0.8rem 0 0.4rem"}}>Exemples intégrés à l'application</div>{ex.map(x=>row(x,true))}</>}
    {lib.ready&&saved.length===0&&emptyHint&&<p className="hint">{emptyHint}</p>}
  </div>;
}

// ── KAHOOT ────────────────────────────────────────────────────
function Kahoot({onAddXP}){
  const [mode,setMode]=useState("menu");
  const [quizzes,setQuizzes]=useState([]);
  const [playing,setPlaying]=useState(null);
  const [qIdx,setQIdx]=useState(0);
  const [chosen,setChosen]=useState(null);
  const [timer,setTimer]=useState(0);
  const [scores,setScores]=useState({});
  const [manualQs,setManualQs]=useState([emptyQuestion()]);
  const [editingId,setEditingId]=useState(null);   // quiz de la bibliothèque en cours de modification
  const [quizTheme,setQuizTheme]=useState("");
  const [mine,setMine]=useState(null);              // réponse donnée à la question en cours (solo)
  const [saveMsg,setSaveMsg]=useState("");
  const lib=useLibrary();
  const [quizTitle,setQuizTitle]=useState("");
  const [quizFiliere,setQuizFiliere]=useState("terminale");
  const [iaTopique,setIaTopique]=useState("");
  const [iaFiliere,setIaFiliere]=useState("terminale");
  const [iaNb,setIaNb]=useState(5);
  const [courseText,setCourseText]=useState("");
  const [generated,setGenerated]=useState([]);
  const [genError,setGenError]=useState("");
  const [loading,setLoading]=useState(false);
  const [combo,setCombo]=useState(0);
  const [liveQuiz,setLiveQuiz]=useState(null);
  const timerRef=useRef(null);
  const colors=["#e74c3c","#3498db","#2ecc71","#f39c12"];

  // Changement d'écran ou de question : on repart du haut de la page
  useEffect(()=>{window.scrollTo(0,0);},[mode,qIdx]);

  const startQuiz=(quiz)=>{
    const initScores={"Moi":0};
    setPlaying(quiz);setQIdx(0);setChosen(null);setMine(null);setScores(initScores);setTimer(quiz.questions[0]?.time||30);setMode("play");setCombo(0);
  };

  useEffect(()=>{
    if(mode!=="play"||chosen!==null) return;
    timerRef.current=setInterval(()=>{setTimer(t=>{if(t<=1){clearInterval(timerRef.current);setChosen(-1);return 0;}return t-1;});},1000);
    return()=>clearInterval(timerRef.current);
  },[mode,qIdx,chosen]);

  const resolve=(payload)=>{
    if(chosen!==null) return;
    clearInterval(timerRef.current);setMine(payload);setChosen(payload.choice??0);
    const q=playing.questions[qIdx];
    if(isCorrectSolo(q,payload)){
      const newCombo=combo+1;setCombo(newCombo);
      onAddXP(XP_GAINS.kahoot_correct,"QCM — bonne réponse");
      if(newCombo===3)onAddXP(XP_GAINS.combo_3,"🔥 Combo x3 !");
      if(newCombo===5)onAddXP(XP_GAINS.combo_5,"⚡ Combo x5 !");
      setScores(prev=>({...prev,Moi:(prev.Moi||0)+500+Math.max(0,timer)*20}));
    }else{setCombo(0);}
  };

  const nextQ=()=>{
    const next=qIdx+1;
    if(next>=playing.questions.length){onAddXP(XP_GAINS.kahoot_win,"🏆 Quiz terminé !");setMode("result");return;}
    setQIdx(next);setChosen(null);setMine(null);setTimer(playing.questions[next]?.time||30);
  };

  const generateQuestions=async(text,fromCourse=false)=>{
    setLoading(true);setGenError("");setGenerated([]);
    try{
      const filiereName={seconde:"assistant en architecture, niveau seconde",premiere:"assistant en architecture, niveau première bac pro",terminale:"assistant en architecture, niveau terminale bac pro"}[iaFiliere];
      const prompt=fromCourse
        ?`À partir de ce cours de lycée professionnel, génère 8 questions QCM. Réponds UNIQUEMENT en JSON valide:\n{"questions":[{"q":"?","answers":["r1","r2","r3","r4"],"correct":0,"time":20}]}\n\nCours:\n${text.slice(0,2000)}`
        :`Tu es professeur en ${filiereName}. Génère ${iaNb} questions QCM sur: "${text}". Réponds UNIQUEMENT en JSON valide:\n{"questions":[{"q":"?","answers":["r1","r2","r3","r4"],"correct":0,"time":20}]}`;
      const resp=await fetch("https://api.anthropic.com/v1/messages",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({model:"claude-sonnet-4-20250514",max_tokens:1000,messages:[{role:"user",content:prompt}]})});
      if(!resp.ok)throw new Error("service");
      const data=await resp.json();
      const raw=data.content.map(c=>c.text||"").join("");
      const parsed=JSON.parse(raw.replace(/```json|```/g,"").trim());
      const ok=(parsed.questions||[]).filter(x=>x&&x.q&&Array.isArray(x.answers)&&x.answers.length===4&&x.answers.every(a=>String(a).trim())&&Number.isInteger(x.correct)&&x.correct>=0&&x.correct<=3);
      if(!ok.length)throw new Error("vide");
      setGenerated(ok.map(x=>({...x,time:x.time||20})));
    }catch{
      // Aucune question de secours : on ne fabrique jamais de faux QCM
      setGenerated([]);
      setGenError("La génération par IA n'est pas disponible pour le moment (service injoignable ou réponse inexploitable). Aucune question n'a été créée. Saisis tes questions à la main ou importe un fichier JSON.");
    }
    setLoading(false);
  };

  if(liveQuiz){
    const saveLiveQuiz=async(quiz)=>{
      const saved=await lib.save(quiz);
      setQuizzes(items=>items.filter(item=>item.id!==quiz.id));
      setLiveQuiz(current=>current?.quiz.id===quiz.id?{...current,quiz:saved}:current);
    };
    return <LiveHost quiz={liveQuiz.quiz} initialGame={liveQuiz.game} onSaveQuiz={saveLiveQuiz} onExit={()=>setLiveQuiz(null)}/>;
  }

  if(mode==="play"&&playing){
    const q=playing.questions[qIdx];
    const sorted=Object.entries(scores).sort((a,b)=>b[1]-a[1]).slice(0,5);
    const timerColor=timer<=5?"#c81e3a":timer<=10?"#a16207":"#8c2f39";
    return <div>
      <PageHeader small stack title={playing.title} back={<Btn onClick={()=>{clearInterval(timerRef.current);setMode("menu");}} variant="secondary" sm>✕ Stop</Btn>}>
        {combo>=2&&<span className="badge" style={tone("#8c2f39")}>🔥 Combo x{combo}</span>}
        <span className="page-meta num">Question {qIdx+1}/{playing.questions.length}</span>
      </PageHeader>
      <Callout>Entraînement individuel : aucun XP ajouté à la progression.</Callout>
      <div className="card card-accent kh-question">
        <h2 className="kh-q">{q.q}</h2>
        <div className="kh-timer" role="timer" aria-label={`${timer} secondes restantes`} style={{color:timerColor}}>{timer}<small>s</small></div>
        <div className="kh-timebar" aria-hidden="true"><div key={qIdx} style={{width:`${Math.max(0,Math.min(100,(timer/(q.time||30))*100))}%`,background:timerColor}}/></div>
      </div>
      <QuestionView key={qIdx} q={q} locked={chosen!==null} onAnswer={resolve} reveal={chosen!==null?{spec:answerSpec(q),mine}:null}/>
      {chosen!==null&&<>
        <div className="banner" data-tone={chosen!==-1&&isCorrectSolo(q,mine)?"ok":"ko"} role="status">
          {chosen!==-1&&isCorrectSolo(q,mine)?"✅ Correct !":(chosen===-1?"⏱️ Temps écoulé":"❌ Incorrect")}
        </div>
        <Card style={{marginBottom:"1rem"}}>
          <div className="overline" style={{marginBottom:"0.3rem"}}>🏆 Scores</div>
          {sorted.map(([name,pts],i)=>(
            <div key={name} className="score-row">
              <span className="score-pos num">{i+1}</span>
              <span className="score-name">{name}</span>
              <span className="score-pts num">{pts} pts</span>
            </div>
          ))}
        </Card>
        <div style={{textAlign:"center"}}><Btn onClick={nextQ}>{qIdx+1<playing.questions.length?"Question suivante →":"Terminer 🏆"}</Btn></div>
      </>}
    </div>;
  }

  if(mode==="result"){
    const sorted=Object.entries(scores).sort((a,b)=>b[1]-a[1]);
    return <div className="result">
      <div className="result-emoji" aria-hidden="true">🏆</div>
      <h1 className="page-title" style={{marginBottom:"1rem"}}>Quiz terminé !</h1>
      <Callout style={{textAlign:"center",fontSize:"0.95rem",marginBottom:"1.5rem"}}>Entraînement terminé : aucun XP ajouté aux comptes élèves.</Callout>
      <Card style={{textAlign:"left",marginBottom:"1.5rem"}}>
        <SectionTitle>Classement final</SectionTitle>
        {sorted.map(([name,pts],i)=>(
          <div key={name} className="score-row">
            <span className="score-pos num" style={{color:"#854d0e",fontSize:"1.05rem"}}>{i===0?"🥇":i===1?"🥈":i===2?"🥉":i+1}</span>
            <span className="score-name">{name}</span>
            <span className="score-pts num">{pts} pts</span>
          </div>
        ))}
      </Card>
      <Btn onClick={()=>setMode("menu")}>← Retour aux quiz</Btn>
    </div>;
  }

  if(mode==="import"){
    return <ImportPanel onBack={()=>setMode("menu")} onUse={(qz)=>{setQuizTitle(qz.title);setQuizFiliere(qz.filiere);setQuizTheme(qz.theme||"");setManualQs(qz.questions);setEditingId(null);setSaveMsg("");setMode("manual");}}/>;
  }

  if(mode==="manual"){
    const addQ=(type)=>setManualQs(prev=>[...prev,emptyQuestion(type)]);
    const valid=manualQs.filter(q=>q.q.trim());
    const issues=valid.flatMap((q,i)=>validateQuestion(q).map(m=>`Q${i+1} : ${m}`));
    const canSave=valid.length>0&&issues.length===0;
    const buildQuiz=()=>({id:editingId||newId(),saved:!!editingId,title:quizTitle||"Quiz sans titre",filiere:quizFiliere,theme:quizTheme,questions:valid});
    // Enregistre dans la bibliothèque si elle est connectée, sinon seulement sur cet écran
    const persist=async()=>{
      const qz=buildQuiz();
      if(lib.ready){
        try{const saved=await lib.save(qz);setSaveMsg("✅ Quiz enregistré dans ta bibliothèque");return saved;}
        catch(e){setSaveMsg("⚠️ Enregistrement impossible : "+(e.message||"erreur"));return null;}
      }
      setQuizzes(p=>[...p.filter(x=>x.id!==qz.id),qz]);setSaveMsg("Quiz gardé jusqu'au rechargement de la page (connecte la bibliothèque pour le conserver)");return qz;
    };
    return <div>
      <PageHeader small icon="✏️" title={editingId?"Modifier le quiz":"Créer un quiz"} back={<Btn onClick={()=>{setMode("menu");setSaveMsg("");}} variant="secondary" sm>← Retour</Btn>}/>
      <Card style={{marginBottom:"1rem"}}>
        <div className="grid-2 stack-sm" style={{gap:"0.8rem"}}>
          <div><Label htmlFor="quiz-titre">Titre</Label><input id="quiz-titre" className="field" placeholder="Titre du quiz..." value={quizTitle} onChange={e=>setQuizTitle(e.target.value)}/></div>
          <div><Label htmlFor="quiz-filiere">Filière</Label>
            <select id="quiz-filiere" className="field" value={quizFiliere} onChange={e=>setQuizFiliere(e.target.value)}>
              <option value="seconde">🏛️ Seconde</option><option value="premiere">📐 1ère TBAA</option><option value="terminale">🏗️ Terminale TBAA</option>
            </select>
          </div>
        </div>
      </Card>
      {manualQs.map((mq,qi)=>(
        <QuestionEditor key={qi} q={mq} index={qi} canRemove={manualQs.length>1}
          onChange={nq=>setManualQs(prev=>prev.map((x,i)=>i===qi?nq:x))}
          onRemove={()=>setManualQs(prev=>prev.filter((_,i)=>i!==qi))}/>
      ))}
      <div className="btn-row" style={{marginBottom:"1rem"}}>
        <Btn onClick={()=>addQ("qcm")} variant="secondary">+ QCM</Btn>
        <Btn onClick={()=>addQ("zone")} variant="secondary">+ Clic sur le plan</Btn>
        <Btn onClick={()=>addQ("num")} variant="secondary">+ Valeur numérique</Btn>
      </div>
      <div className="btn-row">
        <Btn disabled={!canSave} onClick={async()=>{const qz=await persist();if(qz)startQuiz(qz);}}>💾 Sauver & Lancer (solo)</Btn>
        <Btn disabled={!canSave} onClick={async()=>{const qz=await persist();if(qz){setEditingId(qz.saved?qz.id:null);}}} variant="secondary">💾 Sauver seulement</Btn>
      </div>
      {saveMsg&&<p className="hint" role="status" style={{marginTop:"0.6rem"}}>{saveMsg}</p>}
      {!canSave&&<p className="hint" style={{marginTop:"0.6rem"}}>{valid.length===0?"Saisissez au moins une question pour enregistrer le quiz.":`À compléter : ${issues.join(" · ")}`}</p>}
    </div>;
  }

  if(mode==="ia"){
    return <div>
      <PageHeader small icon="🤖" title="Génération IA" back={<Btn onClick={()=>setMode("menu")} variant="secondary" sm>← Retour</Btn>}/>
      <div className="card card-accent" style={{"--accent":"#6d28d9",marginBottom:"1rem"}}>
        <h2 className="card-title">L'IA génère vos questions</h2>
        <div className="form-row">
          <div className="label" id="ia-filiere">Filière</div>
          <div className="chip-row" role="group" aria-labelledby="ia-filiere">
            {[["seconde","🏛️ Seconde"],["premiere","📐 1ère TBAA"],["terminale","🏗️ Terminale TBAA"]].map(([k,label])=>(
              <Chip key={k} active={iaFiliere===k} color="#6d28d9" onClick={()=>setIaFiliere(k)}>{label}</Chip>
            ))}
          </div>
        </div>
        <div className="form-row">
          <Label htmlFor="ia-sujet">Sujet</Label>
          <input id="ia-sujet" className="field" placeholder="Ex: Protection des personnes, disjoncteurs..." value={iaTopique} onChange={e=>setIaTopique(e.target.value)}/>
        </div>
        <div className="form-row" style={{marginBottom:"1.1rem"}}>
          <div className="label" id="ia-nombre">Nombre</div>
          <div className="chip-row" role="group" aria-labelledby="ia-nombre">
            {[5,10,15].map(n=><Chip key={n} active={iaNb===n} color="#6d28d9" onClick={()=>setIaNb(n)}>{n} questions</Chip>)}
          </div>
        </div>
        <Btn onClick={()=>generateQuestions(iaTopique)} color="#6d28d9" disabled={loading} aria-busy={loading}>
          {loading?"⏳ Génération...":"🤖 Générer les questions"}
        </Btn>
      </div>
      {genError&&<div className="alert" role="alert">{genError}</div>}
      {generated.length>0&&<>
        {generated.map((q,i)=>(
          <Card key={i} style={{marginBottom:"0.6rem"}}>
            <div className="overline" style={{color:"#6d28d9",marginBottom:"0.4rem"}}>Q{i+1} · {q.time}s</div>
            <div style={{fontWeight:600,marginBottom:"0.6rem"}}>{q.q}</div>
            <div className="grid-2 stack-sm" style={{gap:"0.4rem"}}>
              {(q.answers||[]).map((a,ai)=>(
                <div key={ai} className="answer-view" data-correct={ai===q.correct}>
                  <span className="dot" style={{background:colors[ai]}} aria-hidden="true"/>
                  <span>{a}</span>
                  {ai===q.correct&&<span role="img" aria-label="Bonne réponse" style={{marginLeft:"auto",fontWeight:700}}>✓</span>}
                </div>
              ))}
            </div>
          </Card>
        ))}
        <div className="btn-row" style={{marginTop:"1rem"}}>
          <Btn onClick={()=>{const q={id:Date.now(),title:`Quiz IA — ${iaFiliere}`,filiere:iaFiliere,questions:generated};setQuizzes(p=>[...p,q]);startQuiz(q);}}>🚀 Lancer</Btn>
          <Btn onClick={()=>{setQuizzes(p=>[...p,{id:Date.now(),title:`Quiz IA — ${iaFiliere}`,filiere:iaFiliere,questions:generated}]);setMode("menu");}} variant="secondary">💾 Sauvegarder</Btn>
        </div>
      </>}
    </div>;
  }

  if(mode==="pdf"){
    return <div>
      <PageHeader small icon="📄" title="Quiz depuis votre cours" back={<Btn onClick={()=>setMode("menu")} variant="secondary" sm>← Retour</Btn>}/>
      <div className="card card-accent" style={{"--accent":"#15803d"}}>
        <h2 className="card-title"><label htmlFor="cours-texte">Collez votre cours ici</label></h2>
        <textarea id="cours-texte" className="field" placeholder="Collez le texte de votre cours ici..." value={courseText} onChange={e=>setCourseText(e.target.value)}/>
        <div style={{marginTop:"0.8rem"}}>
          <Btn onClick={()=>generateQuestions(courseText,true)} color="#15803d" disabled={loading} aria-busy={loading}>
            {loading?"⏳ Génération...":"🤖 Extraire les questions"}
          </Btn>
        </div>
      </div>
      {genError&&<div className="alert" role="alert">{genError}</div>}
      {generated.length>0&&<>
        <div role="status" style={{margin:"1rem 0 0.5rem",fontWeight:700}}>✅ {generated.length} questions générées</div>
        {generated.map((q,i)=>(
          <Card key={i} style={{marginBottom:"0.6rem"}}>
            <div style={{fontWeight:600,marginBottom:"0.5rem"}}>{i+1}. {q.q}</div>
            <div className="grid-2 stack-sm" style={{gap:"0.4rem"}}>
              {(q.answers||[]).map((a,ai)=><div key={ai} className="answer-view" data-correct={ai===q.correct}><span>{LETTRES[ai]}. {a}</span></div>)}
            </div>
          </Card>
        ))}
        <div className="btn-row" style={{marginTop:"1rem"}}>
          <Btn onClick={()=>{const q={id:Date.now(),title:"Quiz depuis cours",filiere:"terminale",questions:generated};setQuizzes(p=>[...p,q]);startQuiz(q);}}>🚀 Lancer</Btn>
          <Btn onClick={()=>{setQuizzes(p=>[...p,{id:Date.now(),title:"Quiz depuis cours",filiere:"terminale",questions:generated}]);setMode("menu");}} variant="secondary">💾 Sauvegarder</Btn>
        </div>
      </>}
    </div>;
  }

  return <div>
    <PageHeader icon="🎮" title="QCM" subtitle="Créez et lancez des quiz interactifs"/>
    <LiveSessions quizzes={lib.items || []} onResume={(quiz,game)=>setLiveQuiz({quiz,game})}/>
    <Callout>⭐ +{XP_GAINS.kahoot_correct} XP par bonne réponse · +{XP_GAINS.kahoot_win} XP à la fin · Bonus combo !</Callout>
    <div className="grid-auto" style={{"--min":"200px",marginBottom:"2rem"}}>
      {[["✏️","Manuel","Questions, plans, 3D","manual","#8c2f39"],["📥","Import ChatGPT","Colle le JSON de tes QCM","import","#0e7490"],["🤖","IA","L'IA génère les questions","ia","#6d28d9"],["📄","Depuis cours","Collez votre cours","pdf","#15803d"]].map(([icon,title,sub,m,col])=>(
        <button type="button" key={m} onClick={()=>{if(m==="manual"){setEditingId(null);setManualQs([emptyQuestion()]);setQuizTitle("");setQuizTheme("");setSaveMsg("");}setMode(m);}} className="mode-card" style={{"--accent":col}}>
          <span className="mode-icon" aria-hidden="true">{icon}</span>
          <span className="mode-title">{title}</span>
          <span className="mode-sub">{sub}</span>
        </button>
      ))}
    </div>
    {!lib.ready&&<LibraryLogin lib={lib}/>}
    <SectionTitle action={<Btn onClick={()=>{setEditingId(null);setManualQs([emptyQuestion()]);setQuizTitle("");setQuizTheme("");setSaveMsg("");setMode("manual");}} sm>+ Nouveau</Btn>}>📋 Quiz sauvegardés</SectionTitle>
    <QuizList lib={lib} extras={quizzes.filter(x=>!(lib.items||[]).some(y=>y.id===x.id))} emptyHint="Aucun quiz enregistré pour l'instant." actions={q=>(<>
      <Btn onClick={()=>setLiveQuiz({quiz:q})} sm color="#a16207">📡 En direct</Btn>
      <Btn onClick={()=>startQuiz(q)} sm variant="secondary">▶ Individuel</Btn>
      <Btn onClick={()=>{setQuizTitle(q.title);setQuizFiliere(q.filiere||"terminale");setQuizTheme(q.theme||"");setManualQs(q.questions.map(x=>({...emptyQuestion(x.type||"qcm"),...x})));setEditingId(q.saved?q.id:null);setSaveMsg("");setMode("manual");}} sm variant="secondary" aria-label={`Modifier ${q.title}`}>✏️</Btn>
      {q.saved&&<Btn onClick={async()=>{
        if(!window.confirm(`Supprimer définitivement « ${q.title} » de la bibliothèque ?`))return;
        try{
          await lib.remove(q.id);
          setQuizzes(items=>items.filter(item=>item.id!==q.id));
        }
        catch(error){window.alert(`Suppression impossible. ${error.message || "Réessaie."}`);}
      }} sm variant="secondary" aria-label={`Supprimer ${q.title}`}>Supprimer</Btn>}
    </>)}/>
  </div>;
}

// ── TUG OF WAR ────────────────────────────────────────────────
function TugOfWar({onAddXP}){
  const lib=useLibrary();
  const [liveQuiz,setLiveQuiz]=useState(null);
  const [phase,setPhase]=useState("setup");
  const [teamA,setTeamA]=useState("Équipe Bleue");
  const [teamB,setTeamB]=useState("Équipe Rouge");
  const [filiere,setFiliere]=useState("terminale");
  const [questions,setQuestions]=useState(blankTow);
  const [qIdx,setQIdx]=useState(0);
  const [scoreA,setScoreA]=useState(0);
  const [scoreB,setScoreB]=useState(0);
  const [history,setHistory]=useState([]);   // une entrée par question jouée : anime l'arène (tir, super-tir…)
  const [ansA,setAnsA]=useState("");
  const [ansB,setAnsB]=useState("");
  const [result,setResult]=useState(null);

  // Changement d'écran ou de question : on repart du haut de la page
  useEffect(()=>{window.scrollTo(0,0);},[phase,qIdx]);

  const addQ=()=>setQuestions(p=>[...p,{q:"",a:""}]);
  const updQ=(i,field,val)=>setQuestions(p=>p.map((q,qi)=>qi===i?{...q,[field]:val}:q));
  const loadFiliere=(f)=>{setFiliere(f);setQuestions(blankTow());};

  const start=()=>{
    const valid=questions.filter(q=>q.q.trim()&&q.a.trim());
    if(!valid.length){alert("Ajoutez au moins une question !");return;}
    setQuestions(valid);setQIdx(0);setScoreA(0);setScoreB(0);setHistory([]);setAnsA("");setAnsB("");setResult(null);setPhase("play");
  };

  const check=(team)=>{
    const q=questions[qIdx];
    const ans=team==="a"?ansA.trim().toLowerCase():ansB.trim().toLowerCase();
    const correct=q.a.toLowerCase();
    const ok=ans===correct||ans.includes(correct)||correct.includes(ans);
    if(ok){
      onAddXP(XP_GAINS.tug_correct,"Tir à la corde — bonne réponse");
      if(team==="a"){setScoreA(sc=>sc+1);setResult({winner:teamA,answer:q.a});}
      else{setScoreB(sc=>sc+1);setResult({winner:teamB,answer:q.a});}
    }else{setResult({winner:null,answer:q.a});}
    const okA=ok&&team==="a"?1:0, okB=ok&&team==="b"?1:0;
    setHistory(h=>[...h,{q:qIdx,okA,okB,a:okA,b:okB,delta:okA-okB}]);
  };

  const nextQ=()=>{
    const next=qIdx+1;
    if(next>=questions.length){
      if(scoreA!==scoreB)onAddXP(XP_GAINS.tug_win,"🏆 Tir à la corde — victoire !");   // une seule fois, au passage en fin de match
      setPhase("end");return;
    }
    setQIdx(next);setAnsA("");setAnsB("");setResult(null);
  };

  if(liveQuiz){return <LiveHost quiz={liveQuiz.quiz} initialGame={liveQuiz.game} initialMode="tug" onExit={()=>setLiveQuiz(null)}/>;}
  const arenaMax=tugMax(questions.length);   // écart qui envoie l'équipe perdante dans la boue

  if(phase==="end"){
    return <div>
      <Rope big pos={Math.max(-arenaMax,Math.min(arenaMax,scoreA-scoreB))} max={arenaMax} moment={tugMoment(history)}
        scores={{A:scoreA,B:scoreB}} names={{A:teamA,B:teamB}} info="Fin du match"
        outcome={tugOutcome({finished:true,won:false,leader:scoreA===scoreB?null:scoreA>scoreB?"A":"B"})}/>
      <div className="result">
      <div className="result-emoji" aria-hidden="true">🎉</div>
      <h1 className="page-title">Fin du match !</h1>
      <div className="result-winner">{scoreA===scoreB?"🤝 Égalité !":scoreA>scoreB?`🏆 ${teamA}`:`🏆 ${teamB}`}</div>
      <Callout style={{textAlign:"center",marginBottom:0}}>Mode sur un seul écran : aucun XP ajouté aux comptes élèves.</Callout>
      <div className="result-scores">
        <div><div className="result-score num" style={{color:"#0e7490"}}>{scoreA}</div><div className="hint">{teamA}</div></div>
        <div className="overline" style={{paddingTop:"1rem"}}>VS</div>
        <div><div className="result-score num" style={{color:"#c81e3a"}}>{scoreB}</div><div className="hint">{teamB}</div></div>
      </div>
      <Btn onClick={()=>{setPhase("setup");setQuestions(blankTow());}}>← Rejouer</Btn>
      </div>
    </div>;
  }

  if(phase==="play"){
    const q=questions[qIdx];
    return <div>
      <Rope big pos={Math.max(-arenaMax,Math.min(arenaMax,scoreA-scoreB))} max={arenaMax} moment={tugMoment(history)}
        scores={{A:scoreA,B:scoreB}} names={{A:teamA,B:teamB}} info={`Question ${qIdx+1}/${questions.length}`}/>
      <div className="card kh-question" style={{marginBottom:"1rem"}}>
        <h1 className="kh-q">{q.q}</h1>
        <div className="page-sub num" style={{marginTop:"0.4rem"}}>Question {qIdx+1}/{questions.length} · Mode sur un seul écran, sans XP enregistré</div>
      </div>
      <div className="grid-2" style={{marginBottom:"1rem"}}>
        {[["a",teamA,"#0e7490",ansA,setAnsA],["b",teamB,"#c81e3a",ansB,setAnsB]].map(([team,name,col,val,setVal])=>(
          <div key={team} className="card card-accent tow-answer" style={{"--accent":col}}>
            <label htmlFor={`reponse-${team}`} className="tow-team-name" style={{display:"block",color:ink(col),marginBottom:"0.5rem"}}>{name}</label>
            <input id={`reponse-${team}`} className="field" style={{textAlign:"center",marginBottom:"0.5rem"}} placeholder="Réponse..." autoComplete="off" value={val} onChange={e=>setVal(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!result)check(team);}}/>
            <Btn onClick={()=>{if(!result)check(team);}} color={col} style={{width:"100%"}} sm disabled={!!result}>Valider ✓</Btn>
          </div>
        ))}
      </div>
      {result&&<>
        <div className="banner" data-tone={result.winner?"ok":"neutral"} role="status">
          {result.winner?`✅ ${result.winner}`:`❌ Incorrect !`} — Réponse : <strong>{result.answer}</strong>
        </div>
        <div style={{textAlign:"center"}}><Btn onClick={nextQ}>{qIdx+1<questions.length?"Question suivante →":"Voir le résultat 🏆"}</Btn></div>
      </>}
    </div>;
  }

  return <div>
    <PageHeader icon="🎯" title="Tir à la corde" subtitle="Deux modes : sur les appareils des élèves, ou sur un seul écran"/>
    <LiveSessions quizzes={lib.items || []} tugOnly onResume={(quiz,game)=>setLiveQuiz({quiz,game})}/>
    <div className="card" style={{marginBottom:"1.2rem",border:"3px solid #111",boxShadow:"6px 6px 0 #111",background:"#fde68a"}}>
      <h2 className="section-title" style={{marginTop:0}}>📡 Sur les appareils des élèves (ordinateur ou téléphone : PIN, lien ou QR code)</h2>
      <p className="hint">Choisis un quiz de ta bibliothèque : PIN + QR code, tu formes les équipes, et l'écran moniteur se projette au tableau.</p>
      {!lib.ready&&<LibraryLogin lib={lib}/>}
      <QuizList lib={lib} extras={[]} emptyHint="Aucun quiz enregistré pour l'instant (page QCM → « + Nouveau »)." actions={q=>(<Btn sm onClick={()=>setLiveQuiz({quiz:q})}>🪢 Lancer</Btn>)}/>
    </div>
    <Callout>Sur un seul écran : les scores restent dans cette séance, sans XP ajouté aux comptes élèves.</Callout>
    <div className="grid-2 stack-xs" style={{marginBottom:"1.2rem"}}>
      {[["a","Équipe Bleue","#0e7490",teamA,setTeamA],["b","Équipe Rouge","#c81e3a",teamB,setTeamB]].map(([t,placeholder,col,val,setVal])=>(
        <div key={t} className="card card-accent" style={{"--accent":col}}>
          <label htmlFor={`equipe-${t}`} className="label" style={{color:ink(col),fontWeight:700,fontSize:"0.8rem"}}>Équipe {t.toUpperCase()}</label>
          <input id={`equipe-${t}`} className="field" placeholder={placeholder} value={val} onChange={e=>setVal(e.target.value)}/>
        </div>
      ))}
    </div>
    <Card style={{marginBottom:"1.2rem"}}>
      <SectionTitle>❓ Questions</SectionTitle>
      <div className="chip-row" role="group" aria-label="Charger les questions d'une filière" style={{marginBottom:"0.9rem"}}>
        <span className="hint">Filière :</span>
        {[["seconde","🏛️"],["premiere","📐"],["terminale","🏗️"]].map(([k,icon])=><Chip key={k} active={filiere===k} onClick={()=>loadFiliere(k)}>{icon} {FILIERES[k]}</Chip>)}
      </div>
      {questions.map((q,i)=>(
        <div key={i} className="q-row">
          <span className="q-num num" aria-hidden="true">{i+1}</span>
          <div className="grid-2 stack-sm">
            <input className="field" aria-label={`Question ${i+1}`} placeholder="Question..." value={q.q} onChange={e=>updQ(i,"q",e.target.value)}/>
            <input className="field" aria-label={`Bonne réponse à la question ${i+1}`} placeholder="Bonne réponse..." value={q.a} onChange={e=>updQ(i,"a",e.target.value)}/>
          </div>
        </div>
      ))}
      <Btn onClick={addQ} variant="secondary" sm>+ Ajouter une question</Btn>
    </Card>
    <Btn onClick={start} className="btn-lg">🎯 Lancer le jeu !</Btn>
  </div>;
}

// ── CHAMPIONSHIP ──────────────────────────────────────────────
function Championship({user}){
  return <div>
    <PageHeader icon="🏆" title="Championnat" subtitle={user.role==="prof"?"Classement général":"Classement de ma classe"}/>
    <LiveChampionship isProf={user.role==="prof"}/>
  </div>;
}

// ── MOODLE ────────────────────────────────────────────────────
function Moodle(){
  return <div>
    <PageHeader icon="🎓" title="Éléa — Moodle"/>
    {[
      {color:"#0e7490",title:"🎓 Qu'est-ce qu'Éléa ?",content:"Éléa est la plateforme Moodle officielle de l'Éducation Nationale. En tant qu'enseignant à l'académie de Versailles, vous avez droit à un espace gratuit avec suivi des élèves, dépôt de fichiers, quiz et forums."},
      {color:"#15803d",title:"✅ Comment obtenir votre espace",steps:["Connectez-vous sur elea.ac-versailles.fr avec vos identifiants académiques","Si pas d'accès → contactez votre référent numérique ou chef d'établissement","Formation gratuite disponible via la DANE de Versailles","Une fois créé → transférez toutes vos ressources depuis ce site"]},
      {color:"#a16207",title:"💡 En attendant Moodle",content:"Ce site fonctionne déjà ! Partagez-le à vos élèves via un simple lien. Accessible depuis n'importe quel téléphone ou ordinateur, sans installation."},
    ].map(({color,title,content,steps})=>(
      <section key={title} className="note" style={{"--accent":color}}>
        <h2 className="note-title">{title}</h2>
        {content&&<p className="note-text">{content}</p>}
        {steps&&<ol className="steps">{steps.map((step,i)=>(
          <li key={i}>
            <span className="step-num" style={tone(color)} aria-hidden="true">{i+1}</span>
            <span>{step}</span>
          </li>
        ))}</ol>}
      </section>
    ))}
  </div>;
}

// ── APP SHELL ─────────────────────────────────────────────────
export default function App(){
  const [boot,setBoot]=useState({state:"loading"});
  useEffect(()=>{
    let off=false;
    bootAccess().then(r=>{if(!off)setBoot(r);}).catch(e=>{if(!off)setBoot({state:"error",message:e.message});});
    return()=>{off=true;};
  },[]);
  if(boot.state==="loading") return <AccessScreen><p role="status" style={{textAlign:"center",color:"#5b6472"}}>⏳ Vérification de l'accès…</p></AccessScreen>;
  if(boot.state!=="ok") return <AccessDenied boot={boot}/>;
  // Page élève du quiz live : même accès par code que le reste du site
  if(window.location.pathname.startsWith("/jouer")) return <LiveJoin/>;
  return <AppShell access={boot.access}/>;
}

function AppShell({access}){
  const [user,setUser]=useState(()=>userFrom(access));
  const [active,setActive]=useState("dashboard");
  const [toasts,setToasts]=useState([]);
  const [levelUp,setLevelUp]=useState(null);
  const [menuOpen,setMenuOpen]=useState(false);

  // Menu repliable (tablette / téléphone) : fermeture avec Échap…
  useEffect(()=>{
    if(!menuOpen) return;
    const onKey=e=>{if(e.key==="Escape")setMenuOpen(false);};
    window.addEventListener("keydown",onKey);
    return()=>window.removeEventListener("keydown",onKey);
  },[menuOpen]);

  // … et dès que la fenêtre repasse en largeur « ordinateur » (la barre latérale redevient fixe)
  useEffect(()=>{
    const desktop=window.matchMedia("(min-width: 900px)");
    const onChange=()=>{if(desktop.matches)setMenuOpen(false);};
    desktop.addEventListener("change",onChange);
    return()=>desktop.removeEventListener("change",onChange);
  },[]);

  // Changement de page : on repart du haut
  useEffect(()=>{window.scrollTo(0,0);},[active]);

  // Le navigateur ne propose plus de montant : seule la base attribue les XP.
  const addXP=async()=>{
    if(!user||user.role==="prof") return;
    const {data,error}=await supabase.rpc("my_access");
    if(error||!data?.roster) return;
    const oldXP=user.xp||0;
    const newXP=data.xp||0;
    const gain=newXP-oldXP;
    if(gain<=0) return;
    const oldLevel=getLevelInfo(oldXP).current.level;
    const newLevel=getLevelInfo(newXP).current.level;
    setUser(prev=>({...prev,xp:newXP}));
    const id=Date.now()+Math.random();
    setToasts(prev=>[...prev,{id,gain,label:"Activités validées"}]);
    if(newLevel>oldLevel){
      const lvlInfo=getLevelInfo(newXP).current;
      setTimeout(()=>setLevelUp(lvlInfo),600);
    }
  };

  // Après une partie (onglet séparé) et lors d'un changement d'écran,
  // relire les XP persistés ; aucun gain optimiste ou fourni par le client.
  useEffect(()=>{
    if(user?.role!=="eleve"||!user?.roster) return;
    let off=false;
    const refresh=async()=>{
      const {data,error}=await supabase.rpc("my_access");
      if(!off&&!error&&data?.roster) setUser(prev=>({...prev,xp:data.xp||0}));
    };
    refresh();
    window.addEventListener("focus",refresh);
    return()=>{off=true;window.removeEventListener("focus",refresh);};
  },[active,user?.role,user?.roster]);

  const removeToast=(id)=>setToasts(prev=>prev.filter(t=>t.id!==id));

  const handleLogout=()=>{ leave(); };

  if(!user) return <Identify onDone={a=>{ setUser(userFrom(a)); setActive("dashboard"); }}/>;

  const panels={
    dashboard:<Dashboard user={user} onAddXP={addXP}/>,
    classes:<Classes user={user}/>,
    notes:<Notes/>,
    roster:<Roster/>,
    kahoot:<Kahoot onAddXP={addXP}/>,
    tugofwar:<TugOfWar onAddXP={addXP}/>,
    championship:<Championship user={user}/>,
    join:<RejoindrePartie/>,
    results:<MesResultats user={user}/>,
    moodle:<Moodle/>
  };

  return <div className="app">
    <a className="skip-link" href="#contenu">Aller au contenu</a>

    {/* Toasts XP */}
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map(t=><XPToast key={t.id} gain={t.gain} label={t.label} onDone={()=>removeToast(t.id)}/>)}
    </div>

    {/* Level up modal */}
    {levelUp&&<LevelUpModal level={levelUp} onClose={()=>setLevelUp(null)}/>}

    {/* Header */}
    <header className="app-header">
      <div className="header-left">
        <button type="button" className="menu-toggle" aria-expanded={menuOpen} aria-controls="menu-principal" aria-label={menuOpen?"Fermer le menu":"Ouvrir le menu"} onClick={()=>setMenuOpen(o=>!o)}>
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" focusable="false"><path d={menuOpen?"M4 4l10 10M14 4L4 14":"M2 4.5h14M2 9h14M2 13.5h14"} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg>
          <span className="menu-toggle-label">Menu</span>
        </button>
        <div className="brand">
          <Logo size={36}/>
          <div className="brand-name">Pro<span>Lycée</span></div>
          <div className="overline brand-tagline">Plateforme pédagogique</div>
        </div>
      </div>
      <div className="header-right">
        {user.role==="eleve"&&(
          <div className="xp-pill" title="Mes points d'expérience">
            <span aria-hidden="true">⭐</span>
            <b className="num">{user.xp||0}</b>
            <small>XP</small>
            <span className="xp-pill-level" aria-hidden="true">{getLevelInfo(user.xp||0).current.icon}</span>
          </div>
        )}
        <div className="user-pill" title={user.name}>
          {user.role==="prof"?"👨‍🏫":"👨‍🎓"} {user.name}
        </div>
        <button type="button" onClick={handleLogout} className="btn btn-secondary btn-sm header-logout">Déconnexion</button>
      </div>
    </header>

    <div className="app-body">
      <Sidebar active={active} setActive={setActive} user={user} open={menuOpen} onClose={()=>setMenuOpen(false)} onLogout={()=>{setMenuOpen(false);handleLogout();}}/>
      <main id="contenu" className="app-main" tabIndex={-1} inert={menuOpen}>
        <div className="app-container">
          {(user.role==='prof'?panels[active]:(STUDENT_PANELS.includes(active)?panels[active]:null))||panels.dashboard}
        </div>
      </main>
    </div>
  </div>;
}
