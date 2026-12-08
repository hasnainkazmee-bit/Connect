import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { marketingView } from "./marketing-template";
import { iconMarkup, BrandIcon } from "./icons";
import { useApp } from "../context";
import { api } from "../api";
import { marketingCompanySnapshot } from "./marketing-companies";
import "./marketing-base.css";
import "./marketing-editorial.css";
import "./marketing-refinement.css";
import { ColabbFooter } from "./marketing-layout";
const NetworkMarketingPreview = lazy(() => import("./network-preview").then(m => ({ default: m.NetworkMarketingPreview })));
import { marketingPhoto } from "./marketing-photos";
import "./marketing-network.css";

const pages: Record<string,string>={home:"/",hire:"/hire",work:"/find-work",how:"/how-it-works",story:"/our-story",network:"/network"};
const photos:Record<string,string>={roof:"roof",detail:"detail",planning:"planning",craft:"craft"};
const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
export function ColabbMarketing({page="home"}:{page?:string}){
 const navigate=useNavigate();const location=useLocation();const app=useApp();const root=useRef<HTMLDivElement>(null);
 const [state,setState]=useState<Record<string,unknown>>({marketingScope:"electrical"});
 const [publicCompanies,setPublicCompanies]=useState(marketingCompanySnapshot);
 const [previewVisible,setPreviewVisible]=useState(false);
 const [previewSlot,setPreviewSlot]=useState<HTMLElement|null>(null);
 useEffect(()=>{
  if(location.hash!=="#mx-messaging-title")return;
  const frame=requestAnimationFrame(()=>document.getElementById("mx-messaging-title")?.scrollIntoView({block:"start"}));
  return()=>cancelAnimationFrame(frame);
 },[page,location.hash]);
 const html=marketingView({state:{...state,marketingPage:page},I:iconMarkup,photo:marketingPhoto,companyLogo:(id:string)=>`<img src="/assets/demo-logos/demo-${id==="riverbend"?"riverbend-renewables-crew":"summit-grid-electric"}-mark.svg" alt=""/>`,publicCompanies});
 useLayoutEffect(()=>{setPreviewSlot(root.current?.querySelector<HTMLElement>("[data-network-preview]")||null)},[html]);
 useEffect(()=>{ if(!previewSlot)return; const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){setPreviewVisible(true);observer.disconnect();}}, {rootMargin:"300px"}); observer.observe(previewSlot);return()=>observer.disconnect();},[previewSlot]);
 function enterNetwork(){if(app.session.user)navigate("/network");else app.signIn("/network")}
 function action(event:React.MouseEvent<HTMLDivElement>){
  const el=(event.target as HTMLElement).closest<HTMLElement>("[data-action]");if(!el)return;
  const a=el.dataset.action!,v=el.dataset.value||"";
  const local:Record<string,string>={"marketing-scope":"marketingScope","marketing-ribbon":"marketingRibbon","marketing-chapter":"marketingChapter","marketing-need":"marketingNeed","marketing-stage":"marketingStage","marketing-network":"marketingNetwork"};
  if(local[a]){setState(s=>({...s,[local[a]]:a==="marketing-stage"?Number(v):v}));requestAnimationFrame(()=>root.current?.querySelector<HTMLElement>(`[data-action="${a}"][data-value="${v}"]`)?.focus({preventScroll:true}));return;}
  if(a==="marketing-page")navigate(pages[v]||"/");
  else if(a==="marketing-companies")navigate("/providers");
  else if(a==="marketing-jobs")navigate("/jobs");
  else if(a==="marketing-need-companies"||a==="marketing-profile")navigate("/providers?trade="+encodeURIComponent(({electrical:"Electrical",crew:"Crews",testing:"Inspection",equipment:"Equipment",maintenance:"Service"} as Record<string,string>)[v]||"Electrical"));
  else if(a==="marketing-start")navigate(v==="post-job"?"/jobs/new":"/claim");
  else if(a==="marketing-signin")app.signIn(v||undefined);
  else if(a==="marketing-support")navigate("/help/"+v);
 }
 return <><div ref={root} className="colabb-marketing" onClick={action} dangerouslySetInnerHTML={{__html:html}}/>{previewSlot&&previewVisible&&createPortal(<Suspense fallback={null}><NetworkMarketingPreview kind={previewSlot.dataset.networkPreview} onEnter={enterNetwork}/></Suspense>,previewSlot)}<ColabbFooter/></>;
}
