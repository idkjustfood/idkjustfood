CREATE TABLE "dinner_round" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"organization_id" text,
	"tag" text,
	"max_minutes" integer,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dinner_vote" (
	"round_id" text NOT NULL,
	"user_id" text NOT NULL,
	"recipe_id" text NOT NULL,
	"liked" boolean NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "dinner_vote_round_id_user_id_recipe_id_pk" PRIMARY KEY("round_id","user_id","recipe_id")
);
--> statement-breakpoint
ALTER TABLE "dinner_round" ADD CONSTRAINT "dinner_round_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dinner_round" ADD CONSTRAINT "dinner_round_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dinner_vote" ADD CONSTRAINT "dinner_vote_round_id_dinner_round_id_fk" FOREIGN KEY ("round_id") REFERENCES "public"."dinner_round"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dinner_vote" ADD CONSTRAINT "dinner_vote_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dinner_vote" ADD CONSTRAINT "dinner_vote_recipe_id_recipe_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipe"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dinner_round_userId_idx" ON "dinner_round" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "dinner_round_organizationId_idx" ON "dinner_round" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "dinner_vote_recipeId_idx" ON "dinner_vote" USING btree ("recipe_id");