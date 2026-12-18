ALTER TABLE "crypto_valuations" ADD COLUMN "source" varchar(6) DEFAULT 'MANUAL' NOT NULL;--> statement-breakpoint
ALTER TABLE "cryptos" ADD COLUMN "quote_symbol" varchar(32);--> statement-breakpoint
ALTER TABLE "cryptos" ADD COLUMN "quote_name" varchar(200);--> statement-breakpoint
ALTER TABLE "fund_valuations" ADD COLUMN "source" varchar(6) DEFAULT 'MANUAL' NOT NULL;--> statement-breakpoint
ALTER TABLE "funds" ADD COLUMN "quote_symbol" varchar(32);--> statement-breakpoint
ALTER TABLE "funds" ADD COLUMN "quote_name" varchar(200);--> statement-breakpoint
ALTER TABLE "stock_valuations" ADD COLUMN "source" varchar(6) DEFAULT 'MANUAL' NOT NULL;--> statement-breakpoint
ALTER TABLE "stocks" ADD COLUMN "quote_symbol" varchar(32);--> statement-breakpoint
ALTER TABLE "stocks" ADD COLUMN "quote_name" varchar(200);--> statement-breakpoint
CREATE UNIQUE INDEX "crypto_valuations_auto_uq" ON "crypto_valuations" USING btree ("crypto_id","date") WHERE source = 'AUTO';--> statement-breakpoint
CREATE UNIQUE INDEX "fund_valuations_auto_uq" ON "fund_valuations" USING btree ("fund_id","date") WHERE source = 'AUTO';--> statement-breakpoint
CREATE UNIQUE INDEX "stock_valuations_auto_uq" ON "stock_valuations" USING btree ("stock_id","date") WHERE source = 'AUTO';