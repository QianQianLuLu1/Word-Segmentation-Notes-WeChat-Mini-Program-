/**
 * 基础库 / 开发者工具在部分环境暴露全局 performance；
 * 运行期已在 engine/stage.ts 的 now() 中做存在性与异常兜底。
 *
 * 本文件不含任何运行期 import，会被开发者工具列为「未使用文件」——
 * 但它提供 `performance` 的唯一全局类型声明，删除后 `npm run typecheck` 直接报错。
 * 请勿按引用可达性删除本文件。
 */
declare const performance: { now(): number };
