import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./AdminDriveFiles.css";

const API=(import.meta.env.VITE_API_URL||"https://arctester.onrender.com").replace(/\/+$/,"");
type DriveItem={id:string;name:string;mimeType:string;size:number;modifiedTime?:string;parents?:string[];webViewLink?:string};
type Listing={rootId:string;parentId:string;files:DriveItem[]};
async function driveRequest<T>(path:string,init:RequestInit={}):Promise<T>{
 const response=await fetch(API+path,{...init,credentials:"include",headers:{"content-type":"application/json",...init.headers}});
 const body=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(typeof body.error==="string"?body.error:"Google Drive request failed.");
 return body as T;
}
function bytes(value:number){if(!value)return "—";const units=["B","KB","MB","GB"];let n=value,i=0;while(n>=1024&&i<units.length-1){n/=1024;i++;}return n.toFixed(i?1:0)+" "+units[i];}
function isText(file:DriveItem){return file.mimeType.startsWith("text/")||/\.(txt|md|csv|json|xml|html?|css|js|ts|tsx|jsx|yaml|yml|log|sql|py|java|c|cpp|h|sh)$/i.test(file.name);}
function isMedia(file:DriveItem){return file.mimeType.startsWith("audio/")||file.mimeType.startsWith("video/");}
export default function AdminDriveFiles(){
 const [listing,setListing]=useState<Listing|null>(null),[stack,setStack]=useState<{id:string;name:string}[]>([]),[selected,setSelected]=useState<DriveItem|null>(null),[content,setContent]=useState(""),[dirty,setDirty]=useState(false),[loading,setLoading]=useState(false),[fileLoading,setFileLoading]=useState(false),[saving,setSaving]=useState(false),[uploading,setUploading]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const parentId=stack.at(-1)?.id;\n const openSequence=useRef(0);
 const load=useCallback(async(id?:string)=>{setLoading(true);setError("");try{const result=await driveRequest<Listing>("/admin/drive-files"+(id?"?parentId="+encodeURIComponent(id):""));setListing(result);}catch(e){setError((e as Error).message);}finally{setLoading(false);}},[]);
 useEffect(()=>{void load(parentId);},[load,parentId]);
 const mediaUrl=useMemo(()=>selected&&isMedia(selected)?API+"/admin/drive-files/"+encodeURIComponent(selected.id)+"/media":null,[selected]);
 async function openFile(file:DriveItem){if(dirty&&!window.confirm("Discard unsaved changes and open another file?"))return;const sequence=++openSequence.current;setSelected(file);setError("");setNotice("");setDirty(false);setContent("");setFileLoading(isText(file));if(isText(file)){try{const result=await driveRequest<{content:string}>("/admin/drive-files/"+encodeURIComponent(file.id)+"/content");if(sequence===openSequence.current)setContent(result.content);}catch(e){if(sequence===openSequence.current)setError((e as Error).message);}finally{if(sequence===openSequence.current)setFileLoading(false);}}}
 async function create(kind:"folder"|"text"){const name=window.prompt(kind==="folder"?"New folder name":"New text file name",kind==="folder"?"New folder":"untitled.txt");if(!name?.trim())return;try{await driveRequest("/admin/drive-files",{method:"POST",body:JSON.stringify({name,parentId:listing?.parentId,kind,content:""})});setNotice(kind==="folder"?"Folder created.":"File created.");await load(parentId);}catch(e){setError((e as Error).message);}}
 async function rename(file:DriveItem){const name=window.prompt("Rename item",file.name);if(!name?.trim()||name===file.name)return;try{await driveRequest("/admin/drive-files/"+encodeURIComponent(file.id),{method:"PATCH",body:JSON.stringify({name})});setNotice("Renamed.");if(selected?.id===file.id)setSelected({...file,name});await load(parentId);}catch(e){setError((e as Error).message);}}
 async function remove(file:DriveItem){if(!window.confirm("Move “"+file.name+"” to Google Drive trash?"))return;try{await driveRequest("/admin/drive-files/"+encodeURIComponent(file.id),{method:"DELETE"});if(selected?.id===file.id){setSelected(null);setContent("");}setNotice("Item moved to Drive trash.");await load(parentId);}catch(e){setError((e as Error).message);}}
 async function save(){if(!selected)return;const savedContent=content;setSaving(true);setError("");try{await driveRequest("/admin/drive-files/"+encodeURIComponent(selected.id),{method:"PATCH",body:JSON.stringify({content:savedContent})});if(content===savedContent){setDirty(false);setNotice("Saved to Google Drive.");}else{setDirty(true);setNotice("Saved the previous version. Your newer edits are still unsaved.");}await load(parentId);}catch(e){setError((e as Error).message);}finally{setSaving(false);}}
 async function uploadFile(file:File){if(file.size>100*1024*1024){setError("Files must be 100 MiB or smaller.");return;}setUploading(true);setError("");setNotice("");try{const query=new URLSearchParams({name:file.name,parentId:listing?.parentId??"",mimeType:file.type||"application/octet-stream"});const response=await fetch(API+"/admin/drive-files/upload?"+query,{method:"POST",credentials:"include",headers:{"content-type":"application/octet-stream"},body:file});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(typeof result.error==="string"?result.error:"Google Drive upload failed.");setNotice("Uploaded "+file.name+".");await load(parentId);}catch(e){setError((e as Error).message);}finally{setUploading(false);}}
 function backTo(id:string){if(dirty&&!window.confirm("Discard unsaved changes and leave this file?"))return;openSequence.current++;setFileLoading(false);const index=stack.findIndex(item=>item.id===id);setStack(index<0?[]:stack.slice(0,index+1));setSelected(null);setContent("");setDirty(false);}
 const mediaSource=selected&&mediaUrl?mediaUrl:null;
 return <section className="admin-drive-files">
  <div className="drive-files-heading"><div><p className="eyebrow">GOOGLE DRIVE</p><h2>File manager</h2><p className="muted">Admin files, text editor and media preview. Lesson packages stay separate.</p></div><button type="button" className="ghost" onClick={()=>void load(parentId)} disabled={loading}>↻ Refresh</button></div>
  {error&&<div className="admin-alert error" role="alert">{error}</div>}{notice&&<div className="admin-alert success" role="status">{notice}</div>}
  <div className="drive-files-toolbar"><button className="primary" type="button" onClick={()=>void create("folder")}>＋ Folder</button><button className="ghost" type="button" onClick={()=>void create("text")}>＋ Text file</button><label className="ghost drive-upload-button">{uploading?"Uploading…":"↑ Upload file"}<input type="file" disabled={uploading} onChange={event=>{const file=event.target.files?.[0];if(file)void uploadFile(file);event.currentTarget.value="";}} /></label><span className="muted">Up to 100 MiB per upload</span></div>
  <div className="drive-files-breadcrumb"><button type="button" onClick={()=>backTo("")}>My ArcTester files</button>{stack.map(item=><span key={item.id}> / <button type="button" onClick={()=>backTo(item.id)}>{item.name}</button></span>)}</div>
  <div className="drive-files-layout">
   <div className="drive-files-list" aria-label="Drive files">
    {loading&&!listing?<p className="muted">Loading files…</p>:null}
    {listing?.files.map(file=><div className={"drive-file-row"+(selected?.id===file.id?" selected":"")} key={file.id}>
      <button className="drive-file-open" type="button" onClick={()=>file.mimeType==="application/vnd.google-apps.folder"?(dirty&&!window.confirm("Discard unsaved changes and open this folder?")?undefined:(openSequence.current++,setFileLoading(false),setStack(current=>[...current,{id:file.id,name:file.name}]),setSelected(null),setContent(""),setDirty(false))):void openFile(file)}>
       <span className="drive-file-icon">{file.mimeType==="application/vnd.google-apps.folder"?"📁":isMedia(file)?(file.mimeType.startsWith("audio/")?"♫":"▶"):"▤"}</span><span className="drive-file-name"><b>{file.name}</b><small>{file.mimeType==="application/vnd.google-apps.folder"?"Folder":bytes(file.size)}</small></span>
      </button><button type="button" className="drive-file-action" title="Rename" aria-label={"Rename "+file.name} onClick={()=>void rename(file)}>✎</button><button type="button" className="drive-file-action danger" title="Delete" aria-label={"Delete "+file.name} onClick={()=>void remove(file)}>×</button>
    </div>)}
    {!loading&&listing?.files.length===0?<p className="muted drive-empty">This folder is empty. Create a folder or text file to start.</p>:null}
   </div>
   <div className="drive-file-editor">
    {!selected?<div className="drive-editor-empty"><span>▤</span><b>Select a file to open</b><small>Text files are editable. Audio and video files play here.</small></div>:<>
      <div className="drive-editor-head"><div><b>{selected.name}</b><small>{selected.mimeType}</small></div>{isText(selected)&&<button className="primary" type="button" disabled={!dirty||saving} onClick={()=>void save()}>{saving?"Saving…":dirty?"Save changes":"Saved"}</button>}</div>
      {isText(selected)?{fileLoading?<div className="drive-editor-empty"><b>Loading file…</b></div>:<textarea className="drive-text-editor" aria-label={"Edit "+selected.name} spellCheck={false} value={content} onChange={e=>{setContent(e.target.value);setDirty(true);}} />}:
       isMedia(selected)?<div className="drive-media-preview">{selected.mimeType.startsWith("audio/")?<audio controls preload="metadata" crossOrigin="use-credentials" src={mediaSource??undefined}>Audio playback is not supported by this browser.</audio>:<video controls preload="metadata" crossOrigin="use-credentials" src={mediaSource??undefined}>Video playback is not supported by this browser.</video>}<p className="muted">Media streams from the connected Drive account.</p></div>:
       <div className="drive-editor-empty"><span>↗</span><b>Preview not available</b><small>This file type cannot be edited in the browser.</small>{selected.webViewLink&&<a href={selected.webViewLink} target="_blank" rel="noreferrer">Open in Google Drive</a>}</div>}
    </>}
   </div>
  </div>
  <p className="muted drive-files-footnote">File operations affect items inside the ArcTester Admin Files folder only. Delete uses Google Drive trash.</p>
 </section>;
}
