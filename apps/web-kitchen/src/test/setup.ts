import * as matchers from '@testing-library/jest-dom/matchers';
import type {} from '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, expect } from 'vitest';

expect.extend(matchers);

// Node 26 expone un localStorage experimental que Vitest puede anteponer al
// navegador simulado. Usar el Storage real de JSDOM, sin tocar el entorno global
// de Windows ni simular la serialización del carrito.
const browserStorage = (globalThis as unknown as { jsdom: { window: Window } }).jsdom.window.localStorage;
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: browserStorage });

afterEach(() => cleanup());
