-- /recipes also mirrors hiking-foods.json: dishes seen in a reel, most of them paired
-- with a recipe researched from other sites. What the reel showed and where the recipe
-- came from are stored apart, so a researched recipe is never credited to the creator.
-- Every array has a default, so the deployed sync keeps working until the new one ships.
alter table public.recipes
	add column section          text,
	add column gear             text[] not null default '{}',
	add column trail_notes      text[] not null default '{}',
	add column idea             text,
	add column idea_ingredients text[] not null default '{}',
	add column research_links   text[] not null default '{}';

alter table public.recipes drop constraint recipes_completeness_check;
alter table public.recipes add constraint recipes_completeness_check
	check (completeness in ('full', 'partial', 'video', 'researched', 'idea'));
