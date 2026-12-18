import {Providers} from "@/components/ui/__tests__/helpers";
import {render,screen,fireEvent,waitFor} from "@testing-library/react";
import {it,expect,vi,beforeEach} from "vitest";
import {RecordReceiptDrawer} from "@/components/money/receipts/record-receipt";
const state=vi.hoisted(()=>({allocate:vi.fn(),record:vi.fn(),enabled:true}));
vi.mock("next/navigation",()=>({useRouter:()=>({push:vi.fn()})}));
vi.mock("@/lib/api/me",()=>({useAiFeature:()=>({enabled:state.enabled})}));
vi.mock("@/lib/api/payments",()=>({useCustomers:()=>({data:[{id:"payer",name:"Example"}]}),useBankAccounts:()=>({data:[]})}));
vi.mock("@/lib/api/receipts",async()=>({
 ...await import("@/lib/api/receipts/logic"),
 useRecordReceipt:()=>({mutateAsync:state.record}),useUndoAllocation:()=>({}),useAllocatePayment:()=>({mutateAsync:state.allocate}),
 usePaymentAdvice:(id:string)=>({data:id==="waiting"?undefined:{message_id:id,is_payment_advice:id!=="refund",next_step:id==="mixed"?"Check each transfer":"Review",warnings:id==="mixed"?[{code:"multiple_transfers",message:"Check each transfer"}]:[],evidence:[],
 payment:id==="first"?{amount:"2475.50",currency:"USD",bank_charges:"24.50",bank_reference:"QA-CR-712",value_date:"2026-12-12",payer_party_id:"payer"}:null,
 invoice_candidates:[{invoice_id:"inv",currency:"USD",outstanding_amount:"700.00"}]}})
}));
vi.mock("@/components/money/shared",()=>({useWorkspaceDay:()=>({today:"2026-12-17",baseCurrency:"USD"}),useHomePack:()=>({}),useMoneyT:()=>((k:string)=>k),useRuleText:()=>vi.fn(),Drawer:({children,footer}:{children: React.ReactNode; footer?: React.ReactNode})=><div>{children}{footer}</div>}));
vi.mock("@/lib/i18n/errors",()=>({useErrorText:()=>vi.fn()}));
vi.mock("@/components/ai",()=>({AiLabel:({children}:{children: React.ReactNode; footer?: React.ReactNode})=><span>{children}</span>,Confidence:()=>null}));
function view(id:string){return <Providers><RecordReceiptDrawer open adviceMessageId={id} onClose={vi.fn()}/></Providers>}
beforeEach(()=>{vi.clearAllMocks();state.enabled=true;state.record.mockResolvedValue({id:'p',amount:'2475.50',currency:'USD',allocations:[],version:1});state.allocate.mockResolvedValue({})});
it('recording leaves allocation to finance',async()=>{
 render(view('first'));fireEvent.click(screen.getByText('receipt.recordAmount'));
 await waitFor(()=>expect(state.record).toHaveBeenCalledOnce());
 expect(state.allocate).not.toHaveBeenCalled();
});
it('preserves extracted charges',async()=>{
 render(view('first'));fireEvent.click(screen.getByText('receipt.recordAmount'));
 await waitFor(()=>expect(state.record).toHaveBeenCalledWith(expect.objectContaining({bank_charges:'24.50',source:'advice_email'})));
});
it.each(['waiting','refund','mixed'])('clears previous fields on %s',(id)=>{
 const v=render(view('first'));expect(screen.getByDisplayValue('QA-CR-712')).toBeTruthy();
 v.rerender(view(id)); if(id==='mixed')expect(screen.getByText('Check each transfer')).toBeTruthy();
 expect(screen.queryByDisplayValue('QA-CR-712')).toBeNull();expect(screen.queryByText('receipt.recordAmount')).toBeNull();
});
it('does not expose cached fields when AI is turned off',()=>{
 const v=render(view('first'));expect(screen.getByDisplayValue('QA-CR-712')).toBeTruthy();
 state.enabled=false;v.rerender(view('first'));expect(screen.queryByDisplayValue('QA-CR-712')).toBeNull();
 expect(screen.getByText('receipt.adviceAiOff')).toBeTruthy();
});
