-- Which model does which kind of work. NULL is a choice from before this column.
-- `{}` lets Tupa choose, and `model` is then the one for everyday questions.
ALTER TABLE assistant_settings ADD COLUMN models TEXT;
