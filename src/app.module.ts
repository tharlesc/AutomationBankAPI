import { Module } from '@nestjs/common';
import { IcredModule } from './icred/icred.module';

@Module({
  imports: [
    // ...outros módulos
    IcredModule,
  ],
})
export class AppModule {}