-- Fecha en que se borraron los datos de una empresa que dejó el servicio.
ALTER TABLE "Company" ADD COLUMN "dataDeletedAt" TIMESTAMP(3);

-- Fecha en que esos datos se quitaron también de las copias de seguridad.
ALTER TABLE "Company" ADD COLUMN "backupsPurgedAt" TIMESTAMP(3);
