import { motor, sorting } from './basic'; import { warehouse } from './ware'; import type { Tpl } from './base'; export * from './base';
export const TPLS: Tpl[] = [motor, sorting, warehouse]; export const tplOf = (id: string) => TPLS.find(t => t.id === id) || TPLS[0];
