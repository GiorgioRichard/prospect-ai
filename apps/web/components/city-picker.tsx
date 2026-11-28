"use client";

import type { Municipality } from "@prospect-ai/contracts";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { inputStyles } from "./ui";

/**
 * Campo de cidades com autocompletar (padrão ARIA combobox + listbox).
 * As cidades escolhidas vão no formulário como vários `municipalityIds`.
 */
export function CityPicker({
  initial,
  search,
}: {
  initial: Municipality[];
  search: (query: string) => Promise<Municipality[]>;
}) {
  const baseId = useId();
  const listboxId = `${baseId}-listbox`;
  const [selected, setSelected] = useState<Municipality[]>(initial);
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<Municipality[]>([]);
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState("");
  const requestRef = useRef(0);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      setOptions([]);
      setOpen(false);
      return;
    }
    const requestId = ++requestRef.current;
    const timer = setTimeout(async () => {
      const found = await search(term);
      if (requestId !== requestRef.current) return; // descarta respostas antigas
      const available = found.filter((m) => !selected.some((s) => s.id === m.id));
      setOptions(available);
      setActive(available.length > 0 ? 0 : -1);
      setOpen(true);
      setStatus(available.length === 0 ? "Nenhuma cidade encontrada." : `${available.length} cidades encontradas.`);
    }, 250);
    return () => clearTimeout(timer);
  }, [query, search, selected]);

  function choose(municipality: Municipality) {
    setSelected((current) => [...current, municipality]);
    setQuery("");
    setOptions([]);
    setOpen(false);
    setStatus(`${municipality.name}/${municipality.uf} adicionada.`);
  }

  function remove(municipality: Municipality) {
    setSelected((current) => current.filter((m) => m.id !== municipality.id));
    setStatus(`${municipality.name}/${municipality.uf} removida.`);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" && options.length > 0) {
      event.preventDefault();
      setOpen(true);
      setActive((i) => (i + 1) % options.length);
    } else if (event.key === "ArrowUp" && options.length > 0) {
      event.preventDefault();
      setActive((i) => (i <= 0 ? options.length - 1 : i - 1));
    } else if (event.key === "Enter" && open && active >= 0) {
      event.preventDefault(); // não envia o formulário ao escolher uma cidade
      const option = options[active];
      if (option) choose(option);
    } else if (event.key === "Escape") {
      setOpen(false);
    }
  }

  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="text-sm font-medium">Cidades</legend>
      {selected.map((m) => (
        <input key={m.id} type="hidden" name="municipalityIds" value={m.id} />
      ))}
      {selected.length > 0 ? (
        <ul className="flex flex-wrap gap-2" aria-label="Cidades selecionadas">
          {selected.map((m) => (
            <li key={m.id} className="flex items-center gap-1 rounded-full border border-border px-3 py-1 text-sm">
              {m.name}/{m.uf}
              <button
                type="button"
                onClick={() => remove(m)}
                className="ml-1 rounded px-1 text-muted hover:text-danger"
                aria-label={`Remover ${m.name}/${m.uf}`}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">Nenhuma cidade selecionada.</p>
      )}
      <div className="relative">
        <label htmlFor={`${baseId}-input`} className="sr-only">
          Buscar cidade
        </label>
        <input
          id={`${baseId}-input`}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-activedescendant={open && active >= 0 ? `${baseId}-opt-${active}` : undefined}
          autoComplete="off"
          placeholder="Digite ao menos 2 letras (ex.: Campinas)"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          className={inputStyles}
        />
        <ul
          id={listboxId}
          role="listbox"
          aria-label="Cidades encontradas"
          hidden={!open || options.length === 0}
          className="absolute z-10 mt-1 max-h-64 w-full overflow-auto rounded-md border border-border bg-surface py-1 shadow"
        >
          {options.map((m, index) => (
            <li
              key={m.id}
              id={`${baseId}-opt-${index}`}
              role="option"
              aria-selected={index === active}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(m);
              }}
              className={`cursor-pointer px-3 py-2 text-sm ${index === active ? "bg-bg font-medium" : ""}`}
            >
              {m.name}/{m.uf}
            </li>
          ))}
        </ul>
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {status}
      </p>
    </fieldset>
  );
}
