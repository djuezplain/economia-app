import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { DbModule } from './db/db.module.js';
import { HealthController } from './health/health.controller.js';
import { envValidationSchema } from './config/env.validation.js';
import { AuthModule } from './auth/auth.module.js';
import { UsersModule } from './users/users.module.js';
import { ApiKeysModule } from './api-keys/api-keys.module.js';
import { CategoriesModule } from './categories/categories.module.js';
import { TransactionsModule } from './transactions/transactions.module.js';
import { DashboardModule } from './dashboard/dashboard.module.js';
import { ImportModule } from './import/import.module.js';
import { GoalsModule } from './goals/goals.module.js';
import { QuotesModule } from './quotes/quotes.module.js';
import { WealthModule } from './wealth/wealth.module.js';
import { DataImportModule } from './data-import/data-import.module.js';
import { GoogleDriveModule } from './google-drive/google-drive.module.js';
import { StockImportModule } from './stock-import/stock-import.module.js';
import { ReceiptImportModule } from './receipt-import/receipt-import.module.js';
import { GroceriesModule } from './groceries/groceries.module.js';
import { ScheduledExportsModule } from './scheduled-exports/scheduled-exports.module.js';
import { ShoppingListsModule } from './shopping-lists/shopping-lists.module.js';
import { RecurringTransactionsModule } from './recurring-transactions/recurring-transactions.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: envValidationSchema,
    }),
    ScheduleModule.forRoot(),
    DbModule,
    AuthModule,
    UsersModule,
    ApiKeysModule,
    CategoriesModule,
    TransactionsModule,
    DashboardModule,
    ImportModule,
    GoalsModule,
    WealthModule,
    QuotesModule,
    DataImportModule,
    GoogleDriveModule,
    StockImportModule,
    ReceiptImportModule,
    GroceriesModule,
    ScheduledExportsModule,
    ShoppingListsModule,
    RecurringTransactionsModule,
  ],
  controllers: [AppController, HealthController],
  providers: [AppService],
})
export class AppModule {}
