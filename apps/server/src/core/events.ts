import { EventEmitter } from 'node:events';
import type { SyncProgressEvent } from '@tunesync/shared';

class SyncEventBus {
  private readonly emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(100);
  }

  emit(event: SyncProgressEvent): void {
    this.emitter.emit('progress', event);
  }

  subscribe(listener: (event: SyncProgressEvent) => void): () => void {
    this.emitter.on('progress', listener);
    return () => {
      this.emitter.off('progress', listener);
    };
  }
}

export const syncEventBus = new SyncEventBus();
