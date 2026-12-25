-- Fecha de ingreso: sin ella no se puede calcular el aguinaldo por duodécimas.
ALTER TABLE "User" ADD COLUMN "hireDate" DATE;
