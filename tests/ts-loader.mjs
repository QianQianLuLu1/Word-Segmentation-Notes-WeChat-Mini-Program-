/** Node 里的 ESM 解析钩子：让小程序源码的「无扩展名相对 import」也能被测试加载 */
export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && !/\.[a-zA-Z]+$/.test(specifier)) {
    for (const suffix of ['.ts', '/index.ts']) {
      try {
        return await nextResolve(specifier + suffix, context);
      } catch (e) {
        // 继续尝试下一个后缀
      }
    }
  }
  return nextResolve(specifier, context);
}
