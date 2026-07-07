import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { IcredTokenService } from './../service/icred.token.service';
import { IcredHttpService } from './../service/icred.http.service';
import { IcredExportService } from './../service/icred.export.service';
import { IcredExportController } from './../controller/icred.controller';

@Module({
  imports: [ConfigModule],
  controllers: [IcredExportController],
  providers: [IcredTokenService, IcredHttpService, IcredExportService],
  exports: [IcredHttpService, IcredExportService],
})
export class IcredModule {}