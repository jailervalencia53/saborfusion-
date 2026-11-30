import type { BillingSnapshot } from './contracts';
// Puerto futuro: un proveedor real tendrá su propio registro de envíos/respuestas.
// No se invoca desde la emisión de documentos de demostración.
export interface FiscalProvider {
 submit(documentId:string,snapshot:BillingSnapshot):Promise<{submissionId:string;state:'SUBMITTED'|'ACCEPTED'|'REJECTED'}>;
}
export const currentFiscalMode={mode:'DEMO_ONLY',submittedToSunat:false,legalValidity:false} as const;
