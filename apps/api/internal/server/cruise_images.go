package server

import (
	"errors"
	"io"
	"net/http"
	"path/filepath"
	"regexp"
	"riverlife/api/internal/service"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
)

var cruiseImageName = regexp.MustCompile(`^([a-f0-9]{64})\.(jpg|png|webp)$`)

func (s *Server) cruiseImageRoutes(api *gin.RouterGroup) {
	api.GET("/cruise-images/:name", func(c *gin.Context) {
		match := cruiseImageName.FindStringSubmatch(c.Param("name"))
		if match == nil {
			c.Status(404)
			return
		}
		c.Header("Cache-Control", "public, max-age=31536000, immutable")
		c.Header("X-Content-Type-Options", "nosniff")
		// The id is the content hash, so a matching validator needs no database read.
		etag := `"` + match[1] + `"`
		if strings.Contains(c.GetHeader("If-None-Match"), etag) {
			c.Header("ETag", etag)
			c.Status(http.StatusNotModified)
			return
		}
		contentType, data, err := s.Service.CruiseImageData(c.Request.Context(), match[1])
		if errors.Is(err, pgx.ErrNoRows) {
			// Images from earlier versions that have not been imported yet.
			c.File(filepath.Join(s.UploadDir, "cruise-images", c.Param("name")))
			return
		}
		if err != nil {
			fail(c, err)
			return
		}
		c.Header("ETag", etag)
		c.Data(http.StatusOK, contentType, data)
	})
	admin := api.Group("/dashboard/admin/cruises", s.requireRole(service.RoleAdmin))
	admin.GET("/images", func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		images, err := s.Service.ListCruiseImages(c.Request.Context())
		if err != nil {
			fail(c, err)
			return
		}
		c.JSON(200, images)
	})
	admin.POST("/images", s.limiter(20), func(c *gin.Context) {
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, service.MaxCruiseImageBytes+(1<<20))
		file, err := c.FormFile("image")
		if err != nil || file.Size <= 0 || file.Size > service.MaxCruiseImageBytes {
			bad(c)
			return
		}
		src, err := file.Open()
		if err != nil {
			bad(c)
			return
		}
		defer src.Close()
		data, err := io.ReadAll(io.LimitReader(src, service.MaxCruiseImageBytes+1))
		if err != nil || len(data) == 0 || len(data) > service.MaxCruiseImageBytes {
			bad(c)
			return
		}
		contentType := http.DetectContentType(data[:min(len(data), 512)])
		if contentType != "image/jpeg" && contentType != "image/png" && contentType != "image/webp" {
			bad(c)
			return
		}
		actor, _ := s.userID(c)
		image, existed, err := s.Service.StoreCruiseImage(c.Request.Context(), data, contentType, file.Filename, actor)
		if err != nil {
			fail(c, err)
			return
		}
		status := 201
		if existed {
			status = 200
		}
		c.JSON(status, gin.H{"url": image.URL, "id": image.ID, "existing": existed, "original_name": image.OriginalName})
	})
}
