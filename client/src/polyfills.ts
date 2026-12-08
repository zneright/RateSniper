import { Buffer } from 'buffer';

// stellar-sdk (pulled in by @cavos/kit) uses Node's global Buffer when it
// builds and signs transactions. Must load before anything imports the SDK.
const g = globalThis as typeof globalThis & { Buffer?: typeof Buffer };
if (!g.Buffer) g.Buffer = Buffer;
