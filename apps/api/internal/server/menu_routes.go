package server

import (
	"net/http"

	"riverlife/api/internal/service"

	"github.com/gin-gonic/gin"
)

// Reusable food and wine entries for the sailing editor.
func (s *Server) menuRoutes(api *gin.RouterGroup) {
	// Public: the customer menu needs category names. Archived categories are
	// included so extras already on a sailing still get a heading.
	api.GET("/cruise-menu-categories", s.limiter(120), func(c *gin.Context) {
		c.Header("Cache-Control", "public, max-age=30")
		categories, err := s.Service.ListMenuCategories(c.Request.Context(), true)
		if err != nil {
			fail(c, err)
			return
		}
		type publicCategory struct {
			ID       string `json:"id"`
			NameTH   string `json:"name_th"`
			NameEN   string `json:"name_en"`
			Archived bool   `json:"archived"`
		}
		out := make([]publicCategory, 0, len(categories))
		for _, category := range categories {
			out = append(out, publicCategory{category.ID, category.NameTH, category.NameEN, category.Archived})
		}
		c.JSON(200, out)
	})
	categories := api.Group("/dashboard/admin/menu-categories", s.requireRole(service.RoleAdmin))
	categories.GET("", func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		list, err := s.Service.ListMenuCategories(c.Request.Context(), c.Query("archived") == "1")
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, list)
	})
	categories.POST("", s.limiter(60), func(c *gin.Context) {
		if c.ContentType() != "application/json" {
			c.AbortWithStatusJSON(415, gin.H{"error": "ต้องส่งข้อมูลแบบ JSON"})
			return
		}
		var in service.MenuCategory
		if c.ShouldBindJSON(&in) != nil {
			bad(c)
			return
		}
		actor, _ := s.userID(c)
		saved, err := s.Service.SaveMenuCategory(c.Request.Context(), in, actor)
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, saved)
	})
	categories.POST("/:id/archive", s.limiter(60), func(c *gin.Context) {
		var in struct {
			Archived bool `json:"archived"`
		}
		if c.ShouldBindJSON(&in) != nil {
			bad(c)
			return
		}
		if err := s.Service.ArchiveMenuCategory(c.Request.Context(), c.Param("id"), in.Archived); err != nil {
			fail(c, err)
			return
		}
		c.Status(204)
	})
	templates := api.Group("/dashboard/admin/table-templates", s.requireRole(service.RoleAdmin))
	templates.GET("", func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		list, err := s.Service.ListTableTemplates(c.Request.Context())
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, list)
	})
	templates.POST("", s.limiter(60), func(c *gin.Context) {
		if c.ContentType() != "application/json" {
			c.AbortWithStatusJSON(415, gin.H{"error": "ต้องส่งข้อมูลแบบ JSON"})
			return
		}
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 256<<10)
		var in service.TableLayoutTemplate
		if c.ShouldBindJSON(&in) != nil {
			bad(c)
			return
		}
		actor, _ := s.userID(c)
		saved, err := s.Service.SaveTableTemplate(c.Request.Context(), in, actor)
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, saved)
	})
	templates.DELETE("/:id", s.limiter(60), func(c *gin.Context) {
		if err := s.Service.DeleteTableTemplate(c.Request.Context(), c.Param("id")); err != nil {
			fail(c, err)
			return
		}
		c.Status(204)
	})
	admin := api.Group("/dashboard/admin/menu-items", s.requireRole(service.RoleAdmin))
	admin.GET("", func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		items, err := s.Service.ListMenuItems(c.Request.Context(), c.Query("archived") == "1")
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, items)
	})
	admin.POST("", s.limiter(60), func(c *gin.Context) {
		if c.ContentType() != "application/json" {
			c.AbortWithStatusJSON(415, gin.H{"error": "ต้องส่งข้อมูลแบบ JSON"})
			return
		}
		var in service.MenuItem
		if c.ShouldBindJSON(&in) != nil {
			bad(c)
			return
		}
		actor, _ := s.userID(c)
		saved, err := s.Service.SaveMenuItem(c.Request.Context(), in, actor)
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, saved)
	})
	admin.POST("/import-sailings", s.limiter(10), func(c *gin.Context) {
		actor, _ := s.userID(c)
		result, err := s.Service.ImportMenuItemsFromSailings(c.Request.Context(), actor)
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, result)
	})
	admin.POST("/:id/archive", s.limiter(60), func(c *gin.Context) {
		var in struct {
			Archived bool `json:"archived"`
		}
		if c.ShouldBindJSON(&in) != nil {
			bad(c)
			return
		}
		if err := s.Service.ArchiveMenuItem(c.Request.Context(), c.Param("id"), in.Archived); err != nil {
			fail(c, err)
			return
		}
		c.Status(204)
	})
}
