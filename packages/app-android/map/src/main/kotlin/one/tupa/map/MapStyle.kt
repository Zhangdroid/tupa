package one.tupa.map

import android.content.Context
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import one.tupa.records.tupaJson

/** The look of our maps, with the names of places in this language as far as the map has them. */
internal fun mapStyle(context: Context, dark: Boolean, language: String): String {
  val file = "tupa/map/${if (dark) "dark" else "light"}.json"
  val text = context.assets.open(file).use { it.reader().readText() }
  val style = tupaJson.parseToJsonElement(text).jsonObject
  val names =
    listOf(language, language.substringBefore('-')).distinct().map {
      JsonArray(listOf(JsonPrimitive("get"), JsonPrimitive("name:$it")))
    }
  val layers =
    style.getValue("layers").jsonArray.map { layer ->
      val layout = layer.jsonObject["layout"] as? JsonObject
      val known = layout?.get("text-field") as? JsonArray ?: return@map layer
      val field = buildJsonArray {
        add(JsonPrimitive("coalesce"))
        names.forEach(::add)
        known.drop(1).forEach(::add)
      }
      JsonObject(layer.jsonObject + ("layout" to JsonObject(layout + ("text-field" to field))))
    }
  return JsonObject(style + ("layers" to JsonArray(layers))).toString()
}
