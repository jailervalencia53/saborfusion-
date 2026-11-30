import {render,screen,fireEvent} from '@testing-library/react';
import {it,expect,vi} from 'vitest';
import {ReceiptFields,receiptInput} from './receipt-fields';
it('boleta por defecto es público general; DNI válido se conserva antes de pagar',()=>{
 expect(receiptInput({kind:'BOLETA'})).toBeUndefined();
 expect(receiptInput({kind:'BOLETA',dni:'12345678',name:' Ana '})).toEqual({kind:'BOLETA',dni:'12345678',name:'Ana'});
 expect(()=>receiptInput({kind:'BOLETA',dni:'123'})).toThrow(/8 dígitos/);
 expect(()=>receiptInput({kind:'FACTURA',ruc:'123',businessName:'Empresa'})).toThrow(/RUC/);
});
it('tipo de documento ofrece boleta y factura y limpia los datos incompatibles',()=>{
 const change=vi.fn();render(<ReceiptFields value={{kind:'BOLETA',dni:'12345678'}} onChange={change}/>);
 expect(screen.getByLabelText('Tipo de documento')).toHaveValue('BOLETA');
 fireEvent.change(screen.getByLabelText('Tipo de documento'),{target:{value:'FACTURA'}});
 expect(change).toHaveBeenCalledWith({kind:'FACTURA'});
 expect(screen.getByText(/Se emite automáticamente/)).toBeVisible();
});
