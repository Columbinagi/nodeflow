import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function formatShortDate(iso?: string): string {
  if (!iso) return '-';
  return iso.slice(0, 10);
}

export function formatDateTime(iso?: string): string {
  if (!iso) return '-';
  if (iso.length >= 16 && iso.includes('T')) {
    return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
  }
  return iso.slice(0, 10);
}
