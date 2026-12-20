// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {cleanup, render, screen, waitFor} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {afterEach, expect, it, vi} from "vitest";
import {useState} from "react";
import {ReturnActionConfirmDialog} from "./return-action-confirm-dialog";
afterEach(cleanup);
it("requires a trimmed note with a 2000 character limit and keeps cancel first", async()=>{
 const confirm=vi.fn(); const user=userEvent.setup();
 function Harness(){const [note,setNote]=useState("");return <ReturnActionConfirmDialog open onOpenChange={()=>{}} title="Cancelar devolución" description="Confirme la operación. Los cambios quedarán registrados en la auditoría." requireNote note={note} onNoteChange={setNote} onConfirm={confirm} variant="danger"/>;}
 render(<Harness/>);
 expect(screen.getAllByRole("button").map(b=>b.textContent)).toEqual(["Cancelar","Confirmar"]);
 await waitFor(()=>expect(screen.getByRole("button",{name:"Cancelar"})).toHaveFocus());
 expect(screen.getByRole("button",{name:"Confirmar"})).toBeDisabled();
 const input=screen.getByRole("textbox"); expect(input).toBeRequired(); expect(input).toHaveAttribute("maxlength","2000");
 await user.type(input,"   "); expect(screen.getByRole("button",{name:"Confirmar"})).toBeDisabled();
 await user.type(input,"Motivo"); await user.click(screen.getByRole("button",{name:"Confirmar"}));
 expect(confirm).toHaveBeenCalledTimes(1);
});
