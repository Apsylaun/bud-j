'use client';
import { useEffect, useState } from 'react';

// Colonnes réordonnables (glisser-déposer des en-têtes), ordre mémorisé sur l'appareil.
export const COLS = { date: ['Date', '50px'], year: ['Année', '46px'], label: ['Libellé', 'minmax(0,1fr)'], account: ['Compte', '140px'], category: ['Catégorie', '150px'], amount: ['Montant', '96px'] };

export const DEFAULT_ORDER = ['date', 'year', 'label', 'account', 'category', 'amount'];

export function useWide() {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const m = window.matchMedia('(min-width: 900px)');
    const f = () => setWide(m.matches);
    f();
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return wide;
}

export function useColumnOrder() {
  const [order, setOrder] = useState(DEFAULT_ORDER);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('budj.cols') || 'null');
      if (Array.isArray(saved) && saved.length === DEFAULT_ORDER.length && DEFAULT_ORDER.every((k) => saved.includes(k))) setOrder(saved);
    } catch (e) { /* ordre par défaut */ }
  }, []);
  const save = (o) => {
    setOrder(o);
    try { localStorage.setItem('budj.cols', JSON.stringify(o)); } catch (e) { /* stockage indisponible */ }
  };
  return [order, save];
}
