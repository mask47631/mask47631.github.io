/** 极简的类型化事件订阅 */
export class Emitter<Events extends object> {
  private readonly handlers = new Map<keyof Events, Set<(payload: never) => void>>();

  /** 订阅事件，返回取消订阅的函数 */
  on<K extends keyof Events>(type: K, handler: (payload: Events[K]) => void): () => void {
    const set = this.handlers.get(type) ?? new Set<(payload: never) => void>();
    this.handlers.set(type, set);
    const cast = handler as (payload: never) => void;
    set.add(cast);
    return () => {
      set.delete(cast);
    };
  }

  emit<K extends keyof Events>(type: K, ...args: Events[K] extends void ? [] : [payload: Events[K]]): void {
    const set = this.handlers.get(type);
    if (!set) return;
    const [payload] = args as unknown as [Events[K]];
    // 复制一份再遍历，订阅者在回调里取消订阅也不会漏掉其他人
    for (const handler of [...set]) (handler as (payload: Events[K]) => void)(payload);
  }
}
