import React from 'react';
import { CreditCard, PlusCircle, Wallet } from 'lucide-react';

export interface QuickStartSetupCardProps {
  onQuickAction: (tab: string) => void;
}

export const QuickStartSetupCard: React.FC<QuickStartSetupCardProps> = ({ onQuickAction }) => {
  const steps = [
    {
      step: '1',
      title: 'Isi Saldo Awal Dompet',
      description: 'Masukkan saldo kas, rekening bank, atau e-wallet Anda saat ini.',
      actionLabel: 'Atur Dompet',
      tab: 'accounts',
      icon: Wallet,
    },
    {
      step: '2',
      title: 'Catat Transaksi Pertama',
      description: 'Tambahkan pemasukan gaji atau pengeluaran harian untuk mulai memantau arus kas.',
      actionLabel: 'Catat Transaksi',
      tab: 'transactions',
      icon: PlusCircle,
    },
    {
      step: '3',
      title: 'Tambahkan Cicilan / KPR',
      description: 'Opsional: catat KPR atau cicilan aktif agar jadwal pembayaran terpantau otomatis.',
      actionLabel: 'Kelola Cicilan',
      tab: 'debts',
      icon: CreditCard,
    },
  ] as const;

  return (
    <section
      aria-label="Panduan mulai cepat 60 detik"
      className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-4"
    >
      <div className="space-y-1">
        <h2 className="text-base font-bold text-slate-900">
          Mulai Cepat dalam 60 Detik
        </h2>
        <p className="text-xs sm:text-sm text-slate-600">
          Akun Anda masih kosong. Selesaikan 3 langkah singkat di bawah agar ringkasan kekayaan bersih dan arus kas langsung terhitung akurat.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {steps.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.step}
              className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-md bg-blue-600 text-white text-xs font-bold font-mono inline-flex items-center justify-center shrink-0">
                    {item.step}
                  </span>
                  <Icon className="h-4 w-4 text-slate-600 shrink-0" aria-hidden="true" />
                  <h3 className="text-xs sm:text-sm font-bold text-slate-900">{item.title}</h3>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">{item.description}</p>
              </div>

              <button
                type="button"
                onClick={() => onQuickAction(item.tab)}
                className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-lg bg-white hover:bg-blue-50 border border-slate-300 hover:border-blue-400 text-xs font-semibold text-slate-800 hover:text-blue-700 transition-colors cursor-pointer"
              >
                {item.actionLabel}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
};
