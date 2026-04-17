import { createContext, useContext, useState, useCallback } from "react";
import { X, CheckCircle2, AlertTriangle, XCircle, Info } from "lucide-react";

const ToastContext = createContext(null);

export function useToast() {
  return useContext(ToastContext);
}

const ICONS = {
  success: CheckCircle2,
  warning: AlertTriangle,
  error: XCircle,
  info: Info,
};

const STYLES = {
  success: "border-emerald-500/40 bg-emerald-950/80 text-emerald-300",
  warning: "border-amber-500/40 bg-amber-950/80 text-amber-300",
  error: "border-red-500/40 bg-red-950/80 text-red-300",
  info: "border-sky-500/40 bg-sky-950/80 text-sky-300",
};

function Toast({ id, type = "info", message, onClose }) {
  const Icon = ICONS[type];
  return (
    <div
      className={`flex items-start gap-3 px-4 py-3 rounded-lg border backdrop-blur-md shadow-2xl max-w-sm text-sm animate-toast-in ${STYLES[type]}`}
    >
      <Icon className="w-4 h-4 mt-0.5 shrink-0" />
      <span className="flex-1 leading-relaxed">{message}</span>
      <button onClick={() => onClose(id)} className="opacity-60 hover:opacity-100 transition-opacity ml-1">
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const show = useCallback((message, type = "info", duration = 4000) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, type }]);
    if (duration > 0) {
      setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), duration);
    }
    return id;
  }, []);

  const close = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ show }}>
      {children}
      <div className="fixed bottom-6 right-6 z-50 flex flex-col gap-2">
        {toasts.map((t) => (
          <Toast key={t.id} {...t} onClose={close} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}