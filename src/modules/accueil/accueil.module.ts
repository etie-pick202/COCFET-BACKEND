import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FileModule } from '../file/file.module';
import { AccueilController } from './accueil.controller';
import { AccueilService } from './accueil.service';
import { MediaAccueil } from './entities/media-accueil.entity';

@Module({
  imports: [TypeOrmModule.forFeature([MediaAccueil]), FileModule],
  controllers: [AccueilController],
  providers: [AccueilService],
})
export class AccueilModule {}
