import { Body, Controller, Param, Post, Put, Query, Get } from "@nestjs/common";
import { IsString } from "class-validator";

// nestjs-realworld-example-app src/article/dto: DTOs with no validators, read with no
// `ValidationPipe`. `whitelist` would strip every field of them.
export class CreateArticleDto {
  title!: string;
  body!: string;
}

export class UpdateArticleDto {
  title?: string;
}

export class CreateCommentDto {
  body!: string;
}

export class SearchDto {
  @IsString()
  tag!: string;
}

@Controller("articles")
export class ArticlesController {
  @Post()
  create(@Body() article: CreateArticleDto) {
    return article;
  }

  @Put(":slug")
  update(@Param("slug") slug: string, @Body() article: UpdateArticleDto) {
    return { slug, article };
  }

  @Post(":slug/comments")
  comment(@Param("slug") slug: string, @Body() comment: CreateCommentDto) {
    return { slug, comment };
  }

  @Get()
  search(@Query() query: SearchDto) {
    return query;
  }
}
