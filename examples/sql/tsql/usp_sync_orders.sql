CREATE OR ALTER PROCEDURE [dbo].[usp_finalize_orders]
AS
BEGIN
  SET NOCOUNT ON;

  UPDATE [dbo].[orders]
     SET status = N'closed',
         updated_at = SYSUTCDATETIME()
   WHERE status = N'staged';
END
GO

CREATE OR ALTER PROCEDURE [dbo].[usp_sync_orders]
  @customer_id INT = NULL
AS
BEGIN
  SET NOCOUNT ON;

  WITH ranked_orders AS (
    SELECT
      o.order_id,
      o.customer_id,
      o.status,
      ROW_NUMBER() OVER (PARTITION BY o.customer_id ORDER BY o.updated_at DESC) AS rn
    FROM [dbo].[orders] o
    JOIN [dbo].[customers] c ON c.customer_id = o.customer_id
    WHERE c.active = 1
      AND (@customer_id IS NULL OR o.customer_id = @customer_id)
  ),
  latest_orders AS (
    SELECT order_id, customer_id, status
      FROM ranked_orders
     WHERE rn = 1
  )
  INSERT INTO [dbo].[order_stage] (order_id, customer_id, status)
  SELECT order_id, customer_id, status
    FROM latest_orders;

  EXEC [dbo].[usp_finalize_orders];
END
GO
