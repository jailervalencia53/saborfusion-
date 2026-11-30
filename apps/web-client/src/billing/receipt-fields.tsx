import './receipt-fields.css';
export interface ReceiptInput{kind:'BOLETA'|'FACTURA';name?:string;dni?:string;ruc?:string;businessName?:string;address?:string}
export function receiptInput(value:ReceiptInput):ReceiptInput|undefined{
 const result={kind:value.kind,...Object.fromEntries(Object.entries(value).filter(([key,v])=>key!=='kind'&&typeof v==='string'&&v.trim()).map(([key,v])=>[key,(v as string).trim()]))} as ReceiptInput;
 if(result.kind==='BOLETA'){
  if(result.dni&&!/^\d{8}$/.test(result.dni))throw Error('Ingresa un DNI de 8 dígitos o deja el campo vacío.');
  if((result.name?.length??0)>150)throw Error('El nombre admite hasta 150 caracteres.');
  return result.name||result.dni?result:undefined;
 }
 if(!/^\d{11}$/.test(result.ruc??'')||!result.businessName)throw Error('La factura requiere RUC de 11 dígitos y razón social antes de pagar.');
 return result;
}
export function ReceiptFields({value,onChange,disabled=false}:{value:ReceiptInput;onChange:(value:ReceiptInput)=>void;disabled?:boolean}){
 return <fieldset className="receipt-fields" disabled={disabled}><legend>Comprobante al pagar</legend><label>Tipo de documento<select value={value.kind} onChange={event=>onChange({kind:event.target.value as ReceiptInput['kind']})}><option value="BOLETA">Boleta</option><option value="FACTURA">Factura</option></select></label>{value.kind==='BOLETA'?<details><summary>{value.dni?'DNI '+value.dni:'Añadir nombre o DNI (opcional)'}</summary><label>Nombre para la boleta<input maxLength={150} value={value.name??''} onChange={event=>onChange({...value,name:event.target.value})}/></label><label>DNI para la boleta<input inputMode="numeric" maxLength={8} value={value.dni??''} onChange={event=>onChange({...value,dni:event.target.value})}/></label></details>:<><label>RUC del cliente<input inputMode="numeric" maxLength={11} value={value.ruc??''} onChange={event=>onChange({...value,ruc:event.target.value})}/></label><label>Razón social<input maxLength={200} value={value.businessName??''} onChange={event=>onChange({...value,businessName:event.target.value})}/></label><label>Dirección fiscal<input maxLength={250} value={value.address??''} onChange={event=>onChange({...value,address:event.target.value})}/></label></>}<small>Se emite automáticamente al confirmar el pago. Documento de demostración, sin validez tributaria.</small></fieldset>;
}
