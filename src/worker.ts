/** Para usar un worker como si fuera una función asíncrona: `serve` va dentro del worker y `remote`, fuera. */

interface Call<Args> {
  id: number;
  args: Args;
}

interface Reply<Result> {
  id: number;
  result?: Result;
  error?: string;
}

/** `create` hace el worker la primera vez que se usa. */
export function remote<Args, Result>(create: () => Worker): (args: Args) => Promise<Result> {
  const waiting = new Map<number, { resolve: (result: Result) => void; reject: (error: Error) => void }>();
  let worker: Worker | null = null;
  let nextId = 0;

  function start(): Worker {
    const started = create();
    started.onmessage = ({ data: { id, result, error } }: MessageEvent<Reply<Result>>) => {
      const job = waiting.get(id);
      waiting.delete(id);
      if (error === undefined) job?.resolve(result as Result);
      else job?.reject(new Error(error));
    };
    // Si no ha podido arrancar (sin conexión, por ejemplo) no contestará nunca: la próxima vez se hace otro
    started.onerror = () => {
      worker = null;
      for (const { reject } of waiting.values()) reject(new Error('El worker no ha podido arrancar'));
      waiting.clear();
    };
    return started;
  }

  return (args) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      waiting.set(id, { resolve, reject });
      worker ??= start();
      worker.postMessage({ id, args } satisfies Call<Args>);
    });
}

/** `transfer` dice qué memoria del resultado se entrega en vez de copiarse. */
export function serve<Args, Result>(work: (args: Args) => Result | Promise<Result>, transfer: (result: Result) => Transferable[]): void {
  const scope = self as unknown as {
    onmessage: (event: MessageEvent<Call<Args>>) => void;
    postMessage(reply: Reply<Result>, transfer?: Transferable[]): void;
  };
  scope.onmessage = async ({ data: { id, args } }) => {
    try {
      const result = await work(args);
      scope.postMessage({ id, result }, transfer(result));
    } catch (error) {
      scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
    }
  };
}
