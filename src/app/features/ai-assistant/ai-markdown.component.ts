import { Component, ViewEncapsulation, computed, input } from "@angular/core";
import MarkdownIt from "markdown-it";

const markdown = new MarkdownIt({ html: false, breaks: true, linkify: false })
  .disable(["link", "autolink", "image"]);

@Component({
  selector: "app-ai-markdown",
  standalone: true,
  template: '<div class="ai-markdown" [innerHTML]="html()"></div>',
  styleUrl: "./ai-markdown.component.css",
  // Scope styles by selector so they also apply to the Markdown-generated elements.
  encapsulation: ViewEncapsulation.None,
})
export class AiMarkdownComponent {
  readonly text = input.required<string>();
  protected readonly html = computed(() => markdown.render(this.text()));
}
