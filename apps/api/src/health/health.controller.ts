import { Controller, Get, HttpCode, HttpStatus, Inject, Res } from '@nestjs/common'
import type { FastifyReply } from 'fastify'
import { ApiOkResponse, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger'
import { HealthStatusDto } from './dto/health-status.dto.js'
import { HealthService } from './health.service.js'

/** Liveness/readiness endpoints for k3s on Hetzner. */
@ApiTags('health')
@Controller('v1/health')
export class HealthController {
  constructor(@Inject(HealthService) private readonly healthService: HealthService) {}

  @Get('live')
  @HttpCode(200)
  @ApiOkResponse({ type: HealthStatusDto, description: 'The process is running.' })
  live(): HealthStatusDto {
    return { status: 'ok' }
  }

  @Get('ready')
  @ApiOkResponse({ type: HealthStatusDto, description: 'The database is reachable.' })
  @ApiServiceUnavailableResponse({ type: HealthStatusDto, description: 'The database is not reachable.' })
  async ready(@Res({ passthrough: true }) reply: FastifyReply): Promise<HealthStatusDto> {
    const reachable = await this.healthService.isDatabaseReachable()
    if (!reachable) {
      // A probe answer, not an error body: the same HealthStatusDto with 503, and nothing about the cause.
      void reply.status(HttpStatus.SERVICE_UNAVAILABLE)
      return { status: 'error' }
    }
    return { status: 'ok' }
  }
}
