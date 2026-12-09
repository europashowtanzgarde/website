import { z } from 'astro/zod';
import { gueltigerAusschnitt, MAX_NACHWEIS, type Ausschnitt } from './foto';

/**
 * Inhalts-Schema für Bildausschnitt und Fotohinweis.
 * Dieselben Regeln prüft die API über `fotoAngabenGueltig` (src/lib/foto.ts).
 */
export const fotoSchema = z
  .object({
    crop: z.custom<Ausschnitt>(gueltigerAusschnitt, 'Ungültiger Bildausschnitt').optional(),
    ratio: z.number().positive().optional(),
    credit: z.string().max(MAX_NACHWEIS).optional(),
    noCredit: z.boolean().optional(),
  })
  .refine((wert) => !wert.crop || wert.ratio !== undefined, 'Ein Ausschnitt braucht das Seitenverhältnis des Fotos.');
