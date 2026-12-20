package com.restaurantos.common;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

/** Sends browser routes (/pos, /kitchen, ...) to the React app; paths with a dot are real files. */
@Controller
public class SpaController {
    @GetMapping({"/{p:^(?!api|ws|uploads|swagger-ui|v3)[^.]*}", "/{p:^(?!api|ws|uploads|swagger-ui|v3)[^.]*}/**"})
    public String spa() { return "forward:/index.html"; }
}
