#!/usr/bin/env node
// Rebuild every distribution asset from one editable vector master.
import path from 'node:path';
import { BRAND_NAME } from '../src/lib/brand-mark.mjs';
import { exportBrand } from './lib/brand-export.mjs';
const root = path.resolve(import.meta.dirname, '..');
const assets = await exportBrand(root);
console.log(`${BRAND_NAME}: ${assets.length} web, PWA, desktop, mobile and brand assets exported.`);
