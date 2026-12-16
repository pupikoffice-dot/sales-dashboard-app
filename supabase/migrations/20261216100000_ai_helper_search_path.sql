-- Pin the search path on three small AI helper functions (Supabase security advisor:
-- function_search_path_mutable). They only use built-in functions, so an empty path is safe.
alter function public.ai_line_kinds(text) set search_path = '';
alter function public.ai_glossary_touch() set search_path = '';
alter function public.ai_examples_touch() set search_path = '';
