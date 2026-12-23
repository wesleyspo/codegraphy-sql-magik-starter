CREATE OR ALTER PROCEDURE [dbo].[usp_dynamic_report]
  @schema_name SYSNAME,
  @table_name  SYSNAME,
  @status      NVARCHAR(20)
AS
BEGIN
  SET NOCOUNT ON;

  DECLARE @stmt NVARCHAR(MAX);

  -- Table and schema arrive at runtime. Mapping confidence must fall back to source.
  SET @stmt = N'SELECT order_id, customer_id, status
                  FROM ' + QUOTENAME(@schema_name) + N'.' + QUOTENAME(@table_name) + N'
                 WHERE status = @status';

  EXEC sp_executesql
    @stmt,
    N'@status NVARCHAR(20)',
    @status = @status;
END
GO
