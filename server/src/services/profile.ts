import { config } from '../config.js';
import { readDoc, updateDoc } from '../db.js';
import { seal, sealing, unseal } from '../seal.js';

// What a sender tells us about themselves. The first name goes on their receipts, the rest is
// only ever shown back to them.

export interface Profile {
  name: string;
  country: string; // where the sender lives, ISO 3166 alpha-2
  phone?: string;
}
// name and phone are encrypted when DATA_KEY is set
type Stored = { name?: string; sealed?: string; country: string; updatedAt: string };
type Profiles = Record<string, Stored>;

export class ProfileError extends Error {}

// a phone number is only taken if it can be stored encrypted
export const phoneAllowed = sealing;

const regions = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
const text = (v: unknown) => (typeof v === 'string' ? v.normalize('NFC').replace(/\s+/g, ' ').trim() : '');

export function parseProfile(body: unknown): Profile {
  const b = (body ?? {}) as Record<string, unknown>;
  const name = text(b.name);
  // letters only: the name is shown on a public page, so no links or markup
  if (name.length < 2 || name.length > 60 || !/^\p{L}[\p{L}\p{M}'’. -]*$/u.test(name)) throw new ProfileError('Enter your name, letters only');
  const country = text(b.country).toUpperCase();
  if (!/^[A-Z]{2}$/.test(country) || country === 'ZZ' || !regions.of(country)) throw new ProfileError('Pick your country');
  const phone = text(b.phone).replace(/[\s().-]/g, '');
  if (!phone) return { name, country };
  if (!phoneAllowed) throw new ProfileError("This server can't store phone numbers safely, so leave it empty");
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw new ProfileError('Enter the number with its country code, like +63 917 123 4567');
  return { name, country, phone };
}

export async function profileOf(owner: string): Promise<Profile | null> {
  const all = (await readDoc<Profiles>('profiles', config.profilesFile)) ?? {};
  if (!Object.hasOwn(all, owner)) return null;
  const { name, sealed, country } = all[owner];
  if (!sealed) return { name: name ?? '', country };
  return { ...(JSON.parse(unseal(sealed, `profile:${owner}`)) as { name: string; phone?: string }), country };
}

export async function saveProfile(owner: string, p: Profile): Promise<void> {
  const secret = sealing ? { sealed: seal(JSON.stringify({ name: p.name, phone: p.phone }), `profile:${owner}`) } : { name: p.name };
  await updateDoc<Profiles, void>('profiles', config.profilesFile, {}, (all) => {
    all[owner] = { ...secret, country: p.country, updatedAt: new Date().toISOString() };
  });
}

export const firstName = async (owner: string) => (await profileOf(owner))?.name.split(' ')[0];
