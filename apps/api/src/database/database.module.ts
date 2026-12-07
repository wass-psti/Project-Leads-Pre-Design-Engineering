import { Global, Injectable, Module } from "@nestjs/common";
import type { OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { createPrismaClient } from "@plpde/database";

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  readonly prisma = createPrismaClient();

  async onModuleInit() {
    await this.prisma.$connect();
  }

  async onModuleDestroy() {
    await this.prisma.$disconnect();
  }
}

@Global()
@Module({
  providers: [DatabaseService],
  exports: [DatabaseService]
})
export class DatabaseModule {}
