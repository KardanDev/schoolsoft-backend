import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { createClient } from 'redis';
import { APP_CONFIG, type AppConfig } from '../config.js';

@Injectable()
export class RedisService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(RedisService.name);
  private readonly prefix: string;
  private readonly client: ReturnType<typeof createClient>;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.prefix = `schoolsoft:${config.APP_ENV}:`;
    this.client = createClient({
      url: config.REDIS_URL,
      disableOfflineQueue: true,
      socket: {
        connectTimeout: 2000,
        reconnectStrategy: (retries) => Math.min(250 * (retries + 1), 3000),
      },
    });
    this.client.on('error', () => this.logger.warn('Redis connection error'));
  }

  async onModuleInit() {
    // Continue connecting in the background during a cold start. Readiness checks both dependencies.
    void this.client
      .connect()
      .catch(() => this.logger.warn('Redis connection ended'));
  }

  onApplicationShutdown() {
    if (this.client.isOpen) this.client.destroy();
  }

  ping() {
    return this.client.ping();
  }

  readonly authStorage = this.createAuthStorage('auth');
  readonly operatorAuthStorage = this.createAuthStorage('operator-auth');
  private readonly activationStorage = this.createAuthStorage(
    'principal-activation',
  );

  async allowActivationAttempt(ip: string) {
    return (await this.activationStorage.increment(ip, 60)) <= 10;
  }

  private createAuthStorage(namespace: string) {
    const storageKey = (key: string) => `${this.prefix}${namespace}:${key}`;
    return {
      get: (key: string) => this.client.get(storageKey(key)),
      getAndDelete: (key: string) => this.client.getDel(storageKey(key)),
      increment: async (key: string, ttl: number) =>
        Number(
          await this.client.eval(
            'local value = redis.call("INCR", KEYS[1]); if value == 1 then redis.call("EXPIRE", KEYS[1], ARGV[1]); end; return value',
            { keys: [storageKey(key)], arguments: [String(ttl)] },
          ),
        ),
      set: async (key: string, value: string, ttl?: number) => {
        await this.client.set(
          storageKey(key),
          value,
          ttl ? { expiration: { type: 'EX', value: ttl } } : undefined,
        );
      },
      delete: async (key: string) => {
        await this.client.del(storageKey(key));
      },
    };
  }

  async reserveNotification(userId: string, seconds: number) {
    return (
      (await this.client.set(`${this.prefix}email-test:${userId}`, '1', {
        condition: 'NX',
        expiration: { type: 'EX', value: seconds },
      })) === 'OK'
    );
  }
}
