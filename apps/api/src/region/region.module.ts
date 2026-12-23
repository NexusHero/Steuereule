import { Module } from '@nestjs/common'
import { geoIpRegionResolverProvider } from './region-resolver.provider.js'
import { REGION_RESOLVER } from './region-resolver.js'

@Module({ providers: [geoIpRegionResolverProvider], exports: [REGION_RESOLVER] })
export class RegionModule {}
