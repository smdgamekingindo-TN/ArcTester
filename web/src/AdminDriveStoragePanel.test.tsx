import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import AdminDriveStoragePanel from "./AdminDriveStoragePanel";

const connected={configured:true,connected:true,accountEmail:"drive-assets@example.com",folderName:"ArcTester Lesson Packages",quotaBytes:15*1024**3,usedBytes:6*1024**3,availableBytes:9*1024**3,folderUsedBytes:128*1024**2,packageFileCount:42,lastCheckedAt:"2026-11-28T10:00:00.000Z",lastError:null};
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.unstubAllGlobals();});

describe("AdminDriveStoragePanel",()=>{
  it("shows account quota, ArcTester folder usage, and last checked time",async()=>{
    vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify(connected),{status:200})));
    render(<AdminDriveStoragePanel/>);
    await waitFor(()=>expect(screen.getByText("drive-assets@example.com")).toBeTruthy());
    expect(screen.getByText("6 GB")).toBeTruthy();
    expect(screen.getByText("128 MB")).toBeTruthy();
    expect(screen.getByText(/42 file/)).toBeTruthy();
    expect(screen.getByText(/Google account storage/)).toBeTruthy();
  });
  it("keeps storage disconnected when the status endpoint reports no OAuth setup",async()=>{
    vi.stubGlobal("fetch",vi.fn(async()=>new Response(JSON.stringify({configured:false,connected:false,folderName:"ArcTester Lesson Packages",folderUsedBytes:0,packageFileCount:0}),{status:200})));
    render(<AdminDriveStoragePanel/>);
    await waitFor(()=>expect(screen.getByText(/OAuth environment variables are missing/)).toBeTruthy());
    expect((screen.getByRole("button",{name:"Connect Google Drive"}) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/OAuth environment variables are missing/)).toBeTruthy();
  });
  it("disconnects without deleting Drive files",async()=>{
    const fetchMock=vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
      if(init?.method==="DELETE")return new Response(JSON.stringify({ok:true,filesPreserved:true}),{status:200});
      return new Response(JSON.stringify(connected),{status:200});
    });
    vi.stubGlobal("fetch",fetchMock);
    vi.stubGlobal("confirm",vi.fn(()=>true));
    render(<AdminDriveStoragePanel/>);
    await waitFor(()=>expect(screen.getByRole("button",{name:"Disconnect account"})).toBeTruthy());
    fireEvent.click(screen.getByRole("button",{name:"Disconnect account"}));
    await waitFor(()=>expect(fetchMock.mock.calls.some(([,init])=>init?.method==="DELETE")).toBe(true));
    expect(screen.getByRole("status").textContent).toContain("files were preserved");
  });
});
