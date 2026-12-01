import { Injectable } from '@nestjs/common'
import { ThrottlerGuard } from '@nestjs/throttler'
import { USER_ID_KIND_REQUEST_KEY, USER_ID_REQUEST_KEY } from '../auth/user-context.guard.js'

/**
 * Counts per signed-in account (or assistant), else per resolved client address. `req.ips[0]`, which this used before, is the socket
 * peer: behind a proxy every user shared the proxy's one bucket (ADR-0106 D3).
 */
@Injectable()
export class FastifyThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(req: Record<string, unknown>): Promise<string> {
    // A guest id is minted afresh for every request without a guest cookie, so a guest counts by address.
    const userId = req[USER_ID_REQUEST_KEY]
    if (typeof userId === 'string' && req[USER_ID_KIND_REQUEST_KEY] !== 'guest') return userId
    return typeof req.ip === 'string' ? req.ip : 'no-ip'
  }
}
