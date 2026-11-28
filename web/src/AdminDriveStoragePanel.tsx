import { useEffect, useState } from "react";
import "./AdminDriveStoragePanel.css";

type DriveStorageSnapshot = {
  configured:boolean; connected:boolean; accountEmail:string|null; folderName:string;
  quotaBytes:number|null; usedBytes:number|null; availableBytes:number|null;
  folderUsedBytes:number; packageFileCount:number; lastCheckedAt:string|null; lastError:string|null;
};
const API=(import.meta.env.VITE_API_URL||"https://arctester.onrender.com").replace(/\/+$/,"");
const fmt=(value:number|null|undefined)=>{
  if(value==null||!Number.isFinite(value)||value<0)return "—";
  const units=["B","KB","MB","GB","TB"];let n=value,i=0;
  while(n>=1024&&i<units.length-1){n/=1024;i++;}
  return n.toLocaleString(undefined,{maximumFractionDigits:2})+" "+units[i];
};
async function readBody<T>(response:Response):Promise<T>{
  const body=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(typeof (body as {error?:unknown}).error==="string"?(body as {error:string}).error:"Google Drive storage request failed.");
  return body as T;
}
export default function AdminDriveStoragePanel(){
  const [snapshot,setSnapshot]=useState<DriveStorageSnapshot|null>(null);
  const [loading,setLoading]=useState(false),[working,setWorking]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
  async function refresh(){
    setLoading(true);setError("");
    try{const response=await fetch(API+"/admin/storage/google-drive",{credentials:"include",headers:{accept:"application/json"}});
      setSnapshot(await readBody<DriveStorageSnapshot>(response));
    }catch(reason){setError(reason instanceof Error?reason.message:"Google Drive storage status could not be loaded.");}
    finally{setLoading(false);}
  }
  useEffect(()=>{
    void refresh();
    const timer=window.setInterval(()=>void refresh(),60_000);
    const params=new URLSearchParams(window.location.search);
    if(params.get("driveConnected")==="1"){setNotice("Google Drive connected. Storage status is refreshing.");params.delete("driveConnected");params.delete("adminTab");window.history.replaceState({}, "",window.location.pathname+(params.toString()?"?"+params.toString():""));}
    if(params.has("driveConnectError")){setError("Google Drive authorization did not complete. Check OAuth setup and try connecting again.");params.delete("driveConnectError");params.delete("adminTab");window.history.replaceState({}, "",window.location.pathname+(params.toString()?"?"+params.toString():""));}
    return()=>window.clearInterval(timer);
  },[]);
  async function connect(){
    setWorking(true);setError("");setNotice("");
    try{
      const response=await fetch(API+"/admin/storage/google-drive/connect",{method:"POST",credentials:"include",headers:{accept:"application/json","content-type":"application/json"},body:"{}"});
      const body=await readBody<{authorizationUrl:string}>(response);
      if(!body.authorizationUrl)throw new Error("Google authorization URL was not returned.");
      window.location.assign(body.authorizationUrl);
    }catch(reason){setError(reason instanceof Error?reason.message:"Could not start Google Drive authorization.");setWorking(false);}
  }
  async function disconnect(){
    if(!window.confirm("Disconnect Google Drive from ArcTester? Stored package files will remain in Drive and continue using storage space."))return;
    setWorking(true);setError("");setNotice("");
    try{
      const response=await fetch(API+"/admin/storage/google-drive",{method:"DELETE",credentials:"include",headers:{accept:"application/json"}});
      await readBody<{ok:boolean}>(response);setNotice("Google Drive disconnected. Existing Drive files were preserved.");await refresh();
    }catch(reason){setError(reason instanceof Error?reason.message:"Could not disconnect Google Drive.");}
    finally{setWorking(false);}
  }
  const pct=snapshot?.quotaBytes&&snapshot.usedBytes!=null?Math.min(100,Math.max(0,snapshot.usedBytes/snapshot.quotaBytes*100)):null;
  return <section className="admin-panel admin-drive-storage" aria-labelledby="drive-storage-title">
    <div className="admin-panel-head"><div><p className="eyebrow">LESSON & ANIMATION ASSETS</p><h2 id="drive-storage-title">Google Drive storage</h2><small>Private package storage for the lesson and animation engines</small></div><button className="ghost" type="button" disabled={loading||working} onClick={()=>void refresh()}>{loading?"Checking…":"Refresh storage"}</button></div>
    {notice&&<div className="admin-alert success" role="status">{notice}</div>}
    {error&&<div className="admin-alert error" role="alert">{error}</div>}
    <div className="admin-stat-grid admin-monitor-stats">
      <article><span>Connection</span><b>{snapshot?.connected?"Connected":snapshot?.configured?"Disconnected":"Needs setup"}</b><small>{snapshot?.accountEmail??(snapshot?.configured?"Authorize your Google account":"OAuth environment variables are missing")}</small></article>
      <article><span>Google account used</span><b>{fmt(snapshot?.usedBytes)}</b><small>Used across Drive, Gmail and Photos</small></article>
      <article><span>Account space left</span><b>{fmt(snapshot?.availableBytes)}</b><small>Out of {fmt(snapshot?.quotaBytes)} account quota</small></article>
      <article><span>ArcTester folder</span><b>{fmt(snapshot?.folderUsedBytes)}</b><small>{snapshot?.packageFileCount??0} file(s) in {snapshot?.folderName??"ArcTester Lesson Packages"}</small></article>
    </div>
    {pct!==null&&<div className="admin-drive-quota"><div><b>Google account storage</b><span>{pct.toFixed(1)}% used</span></div><div className="admin-monitor-meter" role="img" aria-label={pct.toFixed(1)+" percent of Google account storage used"}><span style={{width:pct+"%"}}/></div></div>}
    {snapshot?.lastError&&<div className="admin-alert error" role="status">{snapshot.lastError}</div>}
    {!snapshot?.connected&&snapshot?.accountEmail&&<p className="admin-muted">Reconnect to refresh total Google account quota. ArcTester folder usage and the package index remain available while disconnected.</p>}
    <div className="admin-drive-actions">
      {!snapshot?.connected?<button className="primary" type="button" disabled={working||snapshot?.configured===false} onClick={()=>void connect()}>{working?"Starting…":"Connect Google Drive"}</button>:<button className="ghost" type="button" disabled={working} onClick={()=>void disconnect()}>{working?"Working…":"Disconnect account"}</button>}
      <small>{snapshot?.lastCheckedAt?"Last checked "+new Date(snapshot.lastCheckedAt).toLocaleString():"Storage has not been checked yet."}</small>
    </div>
    {!snapshot?.configured&&<p className="admin-muted">The API must be configured with Google Drive OAuth client ID, client secret, registered callback URL and a 32-byte token encryption key before account authorization can start.</p>}
    <p className="admin-muted">Files stay private. ArcTester stores the refresh token encrypted on the API server and streams lesson packages through authenticated API routes. Disconnecting does not delete files from Drive.</p>
  </section>;
}
