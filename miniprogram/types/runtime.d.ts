/**
 * 基础库 / 开发者工具在部分环境暴露全局 performance；
 * 运行期已在 engine/stage.ts 的 now() 中做存在性与异常兜底。
 */
declare const performance: { now(): number };
