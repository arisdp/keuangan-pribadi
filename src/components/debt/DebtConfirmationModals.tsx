import React from 'react';
import { AlertCircle, Info } from 'lucide-react';

export interface DebtConfirmModalState {
  isOpen: boolean;
  title: string;
  message: string;
  onConfirm: () => void;
}

export interface DebtAlertModalState {
  isOpen: boolean;
  title: string;
  message: string;
}

export interface DebtConfirmationModalsProps {
  confirmModal: DebtConfirmModalState | null;
  alertModal: DebtAlertModalState | null;
  onCloseConfirm: () => void;
  onCloseAlert: () => void;
}

export const DebtConfirmationModals: React.FC<DebtConfirmationModalsProps> = ({
  confirmModal,
  alertModal,
  onCloseConfirm,
  onCloseAlert,
}) => {
  return (
    <>
      {confirmModal && confirmModal.isOpen && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
          <div
            role="presentation"
            className="fixed inset-0 bg-slate-900/60 transition-opacity"
            onClick={onCloseConfirm}
          />
          <div className="bg-white rounded-xl border border-slate-200 shadow-lg max-w-sm w-full overflow-hidden relative z-10 p-6 space-y-4 animate-slide-in">
            <div className="flex items-center gap-3 text-rose-700">
              <div className="p-2 bg-rose-50 rounded-lg">
                <AlertCircle className="h-5 w-5 text-rose-700" />
              </div>
              <h4 className="font-bold text-slate-900 text-xs uppercase">{confirmModal.title}</h4>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed font-medium">
              {confirmModal.message}
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={onCloseConfirm}
                className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  confirmModal.onConfirm();
                  onCloseConfirm();
                }}
                className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-semibold transition cursor-pointer"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}

      {alertModal && alertModal.isOpen && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
          <div
            role="presentation"
            className="fixed inset-0 bg-slate-900/60 transition-opacity"
            onClick={onCloseAlert}
          />
          <div className="bg-white rounded-xl border border-slate-200 shadow-lg max-w-sm w-full overflow-hidden relative z-10 p-6 space-y-4 animate-slide-in">
            <div className="flex items-center gap-3 text-blue-700">
              <div className="p-2 bg-blue-50 rounded-lg">
                <Info className="h-5 w-5 text-blue-700" />
              </div>
              <h4 className="font-bold text-slate-900 text-xs uppercase">{alertModal.title}</h4>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed font-medium">
              {alertModal.message}
            </p>
            <div className="flex justify-end pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={onCloseAlert}
                className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold transition cursor-pointer"
              >
                Mengerti
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
