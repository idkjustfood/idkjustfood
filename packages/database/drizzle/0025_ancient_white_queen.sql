CREATE TABLE "pantry_stock_item" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"organization_id" text,
	"name" text NOT NULL,
	"quantity" double precision,
	"unit" text,
	"expires_on" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pantry_stock_item" ADD CONSTRAINT "pantry_stock_item_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pantry_stock_item" ADD CONSTRAINT "pantry_stock_item_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pantry_stock_item_userId_idx" ON "pantry_stock_item" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "pantry_stock_item_organizationId_idx" ON "pantry_stock_item" USING btree ("organization_id");