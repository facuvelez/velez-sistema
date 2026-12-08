import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { HelpCircle, X, Send, Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

// Ayuda del sistema SIN IA: busca en las fichas de ayuda (tabla ayuda_sistema, función buscar_ayuda)
// y muestra la que mejor coincide, con otras parecidas como botones.

interface Ficha {
  slug: string;
  titulo: string;
  contenido: string;
  puntos: number;
}

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  titulo?: string;
  sugerencias?: string[]; // títulos de otras fichas que pueden servir
}

const TEMAS = ['Cargar un cliente', 'Dar un turno', 'Registrar un pago', 'Cargar un proveedor', 'Comparador de precios', 'Hacer un presupuesto', '¿Con quién mando mercadería?'];

const WELCOME: ChatMessage = {
  role: 'assistant',
  content: '¡Hola! Soy la ayuda del sistema. Escribí qué querés hacer y te muestro el paso a paso.\n\nPor ejemplo: "¿cómo cargo un proveedor nuevo?" o "¿cómo registro un pago?".',
  sugerencias: TEMAS,
};

const SIN_RESULTADO: ChatMessage = {
  role: 'assistant',
  content: 'No encontré ayuda sobre eso. Probá con otras palabras (por ejemplo "turno", "pago", "proveedor", "presupuesto") o elegí un tema. Si es algo que no está en el sistema, consultalo con el administrador.',
  sugerencias: TEMAS,
};

export const HelpAssistantWidget: React.FC = () => {
  const { session } = useAuth();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, loading, open]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  if (!session) return null;

  const preguntar = async (texto: string) => {
    const text = texto.trim();
    if (!text || loading) return;
    setMessages((prev) => [...prev, { role: 'user', content: text }]);
    setInput('');
    setLoading(true);
    try {
      const { data, error } = await (supabase as any).rpc('buscar_ayuda', { consulta: text, max_res: 3 });
      if (error) throw error;
      const fichas = (Array.isArray(data) ? data : []) as Ficha[];
      if (!fichas.length) {
        setMessages((prev) => [...prev, SIN_RESULTADO]);
      } else {
        const [mejor, ...otras] = fichas;
        // Solo se sugieren las fichas que coinciden casi tanto como la mejor
        const sugerencias = otras.filter((f) => f.puntos >= mejor.puntos * 0.6).map((f) => f.titulo);
        setMessages((prev) => [...prev, { role: 'assistant', titulo: mejor.titulo, content: mejor.contenido, sugerencias }]);
      }
    } catch {
      setMessages((prev) => [...prev, { role: 'assistant', content: 'Tuve un problema para buscar la ayuda. Probá de nuevo en un ratito.' }]);
    } finally {
      setLoading(false);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  };

  return createPortal(
    <>
      {!open && (
        <Button
          onClick={() => setOpen(true)}
          size="icon"
          aria-label="Abrir ayuda del sistema"
          className="fixed bottom-4 right-4 z-50 h-14 w-14 rounded-full shadow-lg"
        >
          <HelpCircle className="h-7 w-7" />
        </Button>
      )}

      {open && (
        <div className="fixed bottom-4 right-4 z-50 flex h-[70vh] max-h-[600px] w-[min(92vw,400px)] flex-col overflow-hidden rounded-xl border bg-card shadow-2xl">
          <div className="flex items-center justify-between gap-2 border-b bg-primary/10 px-4 py-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold">Ayuda del sistema</p>
              <p className="text-sm text-muted-foreground">Te explico cómo usar la app</p>
            </div>
            <Button variant="ghost" size="icon" aria-label="Cerrar ayuda" onClick={() => setOpen(false)}>
              <X className="h-4 w-4" />
            </Button>
          </div>

          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-3 py-3">
            {messages.map((m, i) => (
              <div key={i} className={m.role === 'user' ? 'flex justify-end' : 'flex flex-col items-start gap-1.5'}>
                <div
                  className={
                    'max-w-[90%] whitespace-pre-wrap rounded-lg px-3 py-2 text-sm ' +
                    (m.role === 'user' ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground')
                  }
                >
                  {m.titulo && <p className="mb-1 font-semibold">{m.titulo}</p>}
                  {m.content}
                </div>
                {m.role === 'assistant' && !!m.sugerencias?.length && (
                  <div className="flex max-w-[90%] flex-wrap gap-1.5">
                    {m.sugerencias.map((s) => (
                      <button
                        key={s}
                        type="button"
                        disabled={loading}
                        onClick={() => void preguntar(s)}
                        className="rounded-full border bg-background px-2.5 py-1 text-left text-sm hover:bg-muted disabled:opacity-50"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {loading && (
              <div className="flex justify-start">
                <div className="flex items-center gap-2 rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Buscando...
                </div>
              </div>
            )}
          </div>

          <div className="flex items-end gap-2 border-t p-2">
            <Textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void preguntar(input);
                }
              }}
              placeholder="Escribí tu consulta..."
              rows={1}
              className="max-h-28 min-h-[40px] resize-none text-sm"
            />
            <Button size="icon" onClick={() => void preguntar(input)} disabled={loading || !input.trim()} aria-label="Enviar">
              <Send className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </>,
    document.body,
  );
};

export default HelpAssistantWidget;
